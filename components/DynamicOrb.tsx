'use client';

import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export type OrbState = 'idle' | 'listening' | 'thinking' | 'working' | 'solving';

/**
 * Purely animation timing/shape now — color has moved to the `baseColor`
 * prop below, data-driven by the caller (e.g. TopologyGraph.tsx maps a
 * task's department into it) rather than hardcoded per state. Frequency
 * still governs how "banded" (low) vs. "speckled" (high) the surface
 * ripple reads: thinking uses a broad, coherent wave; solving layers a
 * tighter, higher-frequency one for a busier, more energetic texture.
 */
const STATE_CONFIG: Record<OrbState, {
  rotationSpeed: number;
  displacement: number;
  frequency: number;
  pulseSpeed: number;
}> = {
  idle:      { rotationSpeed: 0.06, displacement: 0.035, frequency: 1.5, pulseSpeed: 0.6 },
  listening: { rotationSpeed: 0.10, displacement: 0.05,  frequency: 2.0, pulseSpeed: 0.9 },
  thinking:  { rotationSpeed: 0.16, displacement: 0.08,  frequency: 2.5, pulseSpeed: 1.3 },
  working:   { rotationSpeed: 0.24, displacement: 0.11,  frequency: 3.5, pulseSpeed: 1.7 },
  solving:   { rotationSpeed: 0.34, displacement: 0.16,  frequency: 5.0, pulseSpeed: 2.2 },
};

const MIN_POINTS = 500;
const MAX_POINTS = 1000;

// The sphere geometry's effective radius is scaled up 60% (within the
// requested 50-75% range) from whatever `radius` the caller passes, so the
// wave displacement reads clearly without zooming in — applied once here
// rather than at every call site.
const RADIUS_SCALE = 1.6;

interface OrbPointsProps {
  state?: OrbState;
  /** CSS/hex color string — data-driven (e.g. a task's department color), not tied to `state`. */
  baseColor?: string;
  radius?: number;
  /** Clamped to the 500-1000/orb performance budget. */
  pointCount?: number;
  /**
   * Optional transient intensity add-on (hover, a status-change flash, etc.),
   * read every frame from a ref rather than a prop — the value changes far
   * faster than a React render cycle should be driven, the same pattern
   * TopologyGraph.tsx's flashUntilRef already uses. 0 = no boost.
   */
  boostRef?: React.MutableRefObject<number>;
}

/**
 * The actual particle sphere + animation loop. Must be rendered as a child
 * of a <Canvas> — its own (via the default-exported <DynamicOrb>), or an
 * existing one elsewhere (e.g. nested inside TopologyGraph's constellation
 * Canvas) — useFrame only works inside the R3F tree, never in a component
 * that merely creates a Canvas.
 */
export function OrbPoints({ state = 'idle', baseColor = '#2dd4bf', radius = 1, pointCount = 750, boostRef }: OrbPointsProps) {
  const count = Math.max(MIN_POINTS, Math.min(MAX_POINTS, pointCount));
  const cfg = STATE_CONFIG[state];
  const effectiveRadius = radius * RADIUS_SCALE;
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.PointsMaterial>(null);
  const groupRef = useRef<THREE.Group>(null);

  // Fibonacci sphere lattice — an even, structured point distribution so
  // the orb reads as a "mathematical sphere," never a chaotic random cloud.
  const basePositions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      arr[i * 3] = Math.cos(theta) * r;
      arr[i * 3 + 1] = y;
      arr[i * 3 + 2] = Math.sin(theta) * r;
    }
    return arr;
  }, [count]);

  const phases = useMemo(
    () => Float32Array.from({ length: count }, () => Math.random() * Math.PI * 2),
    [count]
  );

  // Seeded from basePositions (not zero-filled) so the very first frame —
  // before useFrame has run once — still shows points on the sphere rather
  // than collapsed at the origin.
  const drawPositions = useMemo(() => new Float32Array(basePositions), [basePositions]);
  const parsedBaseColor = useMemo(() => new THREE.Color(baseColor), [baseColor]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const boost = boostRef?.current ?? 0;
    const displacement = cfg.displacement * (1 + boost * 1.5);

    for (let i = 0; i < count; i++) {
      const ix = i * 3, iy = i * 3 + 1, iz = i * 3 + 2;
      const bx = basePositions[ix], by = basePositions[iy], bz = basePositions[iz];
      const phase = phases[i];

      // Layered sine waves keyed off the point's own base position, so the
      // ripple travels across the sphere's surface rather than displacing
      // every point in lockstep along one global axis.
      const wave =
        Math.sin(bx * cfg.frequency + t * cfg.pulseSpeed + phase) * 0.5 +
        Math.sin(by * cfg.frequency * 1.3 + t * cfg.pulseSpeed * 0.8) * 0.3 +
        Math.sin(bz * cfg.frequency * 0.7 + t * cfg.pulseSpeed * 1.4 + phase) * 0.2;

      const displaced = 1 + wave * displacement;
      drawPositions[ix] = bx * displaced * effectiveRadius;
      drawPositions[iy] = by * displaced * effectiveRadius;
      drawPositions[iz] = bz * displaced * effectiveRadius;
    }

    const attr = pointsRef.current?.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (attr) attr.needsUpdate = true;

    if (groupRef.current) {
      groupRef.current.rotation.y += (cfg.rotationSpeed + boost * 0.3) * 0.016;
      groupRef.current.rotation.x = Math.sin(t * 0.2) * 0.15;
    }

    if (materialRef.current) {
      const pulse = 1 + Math.sin(t * cfg.pulseSpeed) * 0.15 + boost * 0.5;
      materialRef.current.color.copy(parsedBaseColor).multiplyScalar(pulse);
    }
  });

  return (
    <group ref={groupRef}>
      <points ref={pointsRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[drawPositions, 3]} />
        </bufferGeometry>
        {/* toneMapped=false + additive blending: keeps the particles
            reacting to a Bloom pass the same way the rest of this app's
            R3F scenes already do, rather than looking like flat dots. */}
        <pointsMaterial
          ref={materialRef}
          color={baseColor}
          size={0.09 * effectiveRadius}
          sizeAttenuation
          transparent
          opacity={0.9}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>
    </group>
  );
}

interface DynamicOrbProps extends OrbPointsProps {
  /** Pixel size of the standalone canvas viewport — this component owns its own <Canvas>. */
  size?: number;
  className?: string;
}

/**
 * Self-contained floating orb widget — owns its own transparent <Canvas>,
 * so it can be dropped anywhere in the DOM as an overlay/status badge (e.g.
 * an "AI is thinking" indicator). pointer-events-none on the wrapper so it
 * never intercepts clicks meant for whatever interactive layer sits behind
 * or around it.
 */
export default function DynamicOrb({ state = 'idle', baseColor, radius = 1, pointCount = 750, boostRef, size = 120, className = '' }: DynamicOrbProps) {
  return (
    <div className={`pointer-events-none ${className}`} style={{ width: size, height: size }}>
      <Canvas camera={{ position: [0, 0, 3], fov: 40 }} gl={{ alpha: true }}>
        <OrbPoints state={state} baseColor={baseColor} radius={radius} pointCount={pointCount} boostRef={boostRef} />
      </Canvas>
    </div>
  );
}
