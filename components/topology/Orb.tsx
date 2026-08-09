'use client';

import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Orb — the shared node primitive for the 3D topology.
 *
 * ONE DRAW CALL PER ORB. Implemented as THREE.Points with a custom
 * ShaderMaterial (the spec's stated alternative to InstancedMesh): all
 * `count` points of a node render in a single call, with size and opacity
 * attenuated per-point on the GPU.
 *
 * HONEST SCALING NOTE: this is one draw call per NODE, not one for the whole
 * scene. Cross-node batching would require a single shared buffer and would
 * make `radius`/`color`/`coherence` per-instance attributes rather than
 * props — incompatible with the per-orb prop signature this spec defines.
 * At the 200-node budget that is 200 point-cloud draws, which integrated
 * graphics sustains comfortably because each is a trivial vertex program with
 * no per-fragment lighting. If the budget later moves past ~1k nodes, the
 * migration path is a single Points cloud with instanced attributes.
 *
 * PATH NOTE: specified as `src/components/topology/Orb.tsx`; placed at
 * `components/topology/Orb.tsx` — this project has no `src/`. See
 * types/topology.ts.
 */

export interface OrbProps {
  /** Points in the cloud. Higher = denser shell, linear vertex cost. */
  count?: number;
  /** World-space shell radius. Use derive.ts's radius(node). */
  radius: number;
  /** Base colour. Use derive.ts's palette mapping. */
  color: THREE.Color;
  /** 0 = diffuse cloud, 1 = tight shell. Use derive.ts's coherence(node). */
  coherence: number;
  /** Emissive intensity 0..1. Use derive.ts's emissive(node). */
  emissive: number;
  /** Pulse frequency in Hz. 0 = static. Use derive.ts's pulseHz(node). */
  pulseHz: number;
  /** Stable per-node seed so a node's cloud is identical across renders. */
  seed: number;
  /** Optional world position. */
  position?: [number, number, number];
}

/**
 * mulberry32 — small, fast, deterministic PRNG.
 *
 * Math.random() is unusable here: the cloud must be IDENTICAL across
 * re-renders and across reloads, or a node's silhouette would shimmer on
 * every state change. Seeding also means two nodes never share a shape by
 * accident, and the same node always looks like itself.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box–Muller. Gaussian (not uniform) so displacement clusters near the shell. */
function gaussian(rand: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uSize;
  uniform float uPulse;      // 0..1 breathing scalar, driven on the CPU
  attribute float aScale;    // per-point size jitter, baked once
  varying float vDepth;
  varying float vScale;

  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Depth attenuation: points shrink with distance exactly as real
    // perspective would. -mvPosition.z is view-space depth (positive in
    // front of the camera). Clamped so a point never explodes in size when
    // the camera is almost coincident with the orb.
    float depth = max(-mvPosition.z, 0.0001);
    vDepth = depth;
    vScale = aScale;

    gl_PointSize = uSize * aScale * (1.0 + uPulse * 0.18) * (300.0 / depth);

    // Sub-pixel points alias into flicker; a floor keeps distant orbs as a
    // stable haze instead of noise.
    gl_PointSize = max(gl_PointSize, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3  uColor;
  uniform float uEmissive;
  uniform float uOpacity;
  varying float vDepth;
  varying float vScale;

  void main() {
    // Round the square point sprite and give it a soft falloff, so the cloud
    // reads as light rather than as a grid of quads.
    vec2 c = gl_PointCoord - vec2(0.5);
    float d = dot(c, c);
    if (d > 0.25) discard;
    float falloff = 1.0 - smoothstep(0.0, 0.25, d);

    // Opacity attenuates with depth so far orbs recede into the fog rather
    // than staying fully opaque and flattening the scene.
    float depthFade = clamp(28.0 / (vDepth + 8.0), 0.0, 1.0);

    // Emissive lifts the core past the bloom threshold; only high-emissive
    // nodes clear it, which is what keeps bloom meaningful.
    vec3 lit = uColor * (0.55 + uEmissive * 0.85);

    gl_FragColor = vec4(lit, falloff * depthFade * uOpacity * vScale);
    #include <colorspace_fragment>
  }
`;

export default function Orb({
  count = 120,
  radius,
  color,
  coherence,
  emissive,
  pulseHz,
  seed,
  position = [0, 0, 0],
}: OrbProps) {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const invalidate = useThree(s => s.invalidate);

  // prefers-reduced-motion. Read via matchMedia rather than a CSS class so it
  // reaches the WebGL layer, which CSS cannot style. Evaluated lazily and
  // guarded for SSR — this component is client-only, but the guard costs
  // nothing and prevents a crash if it is ever imported server-side.
  const reducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const effectivePulseHz = reducedMotion ? 0 : pulseHz;

  /**
   * Point cloud, generated ONCE and memoised on [count, seed, coherence]
   * exactly as specified. `radius` is deliberately NOT a dependency: it is
   * applied as a mesh scale below, so resizing an orb never rebuilds its
   * buffers — which would otherwise reallocate two Float32Arrays on every
   * subtask change.
   */
  const { positions, scales } = useMemo(() => {
    const rand = mulberry32(seed);
    const pos = new Float32Array(count * 3);
    const scl = new Float32Array(count);

    // Fibonacci sphere: the standard low-discrepancy distribution. Uniform
    // random points on a sphere clump visibly; this does not.
    const golden = Math.PI * (3 - Math.sqrt(5));

    for (let i = 0; i < count; i += 1) {
      const y = 1 - (i / Math.max(count - 1, 1)) * 2; // 1 -> -1
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i;

      let px = Math.cos(theta) * r;
      let py = y;
      let pz = Math.sin(theta) * r;

      // Coherence: 1 leaves the point on the unit shell; 0 displaces it along
      // a seeded gaussian, producing a diffuse cloud. Gaussian rather than
      // uniform so the cloud thins outward instead of forming a hard second
      // shell.
      const scatter = (1 - Math.min(Math.max(coherence, 0), 1)) * 0.55;
      if (scatter > 0) {
        px += gaussian(rand) * scatter;
        py += gaussian(rand) * scatter;
        pz += gaussian(rand) * scatter;
      }

      pos[i * 3] = px;
      pos[i * 3 + 1] = py;
      pos[i * 3 + 2] = pz;

      // Size jitter breaks up the uniformity of the Fibonacci lattice, which
      // otherwise reads as a mechanical pattern at close range.
      scl[i] = 0.65 + rand() * 0.7;
    }

    return { positions: pos, scales: scl };
  }, [count, seed, coherence]);

  const uniforms = useMemo(
    () => ({
      uSize: { value: 0.9 },
      uPulse: { value: 0 },
      uColor: { value: color.clone() },
      uEmissive: { value: emissive },
      uOpacity: { value: 1 },
    }),
    // Intentionally built once. Values are pushed imperatively below rather
    // than rebuilding the uniform object, which would force a full shader
    // recompile on every prop change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Push prop changes into the existing uniforms without recompiling.
  useMemo(() => {
    uniforms.uColor.value.copy(color);
    uniforms.uEmissive.value = emissive;
  }, [color, emissive, uniforms]);

  useFrame(state => {
    const mat = materialRef.current;
    if (!mat) return;

    if (effectivePulseHz <= 0) {
      // Static node: settle the pulse to 0 once, then stop requesting frames.
      // This is what makes an idle scene cost zero GPU under frameloop="demand".
      if (uniforms.uPulse.value !== 0) {
        uniforms.uPulse.value = 0;
        invalidate();
      }
      return;
    }

    uniforms.uPulse.value =
      (Math.sin(state.clock.elapsedTime * effectivePulseHz * Math.PI * 2) + 1) * 0.5;

    // frameloop="demand" renders only when something asks it to. A pulsing
    // node must therefore request the NEXT frame itself — without this the
    // animation advances one frame and stops.
    invalidate();
  });

  return (
    <points position={position} scale={radius}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aScale" args={[scales, 1]} />
      </bufferGeometry>
      <shaderMaterial
        ref={materialRef}
        uniforms={uniforms}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        transparent
        // Additive so overlapping orbs build light rather than occluding one
        // another, and depthWrite off so transparent clouds do not punch holes
        // in whatever is behind them.
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </points>
  );
}
