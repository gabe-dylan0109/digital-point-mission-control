'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AuditLogEntry } from '../lib/data';

interface ActivityMatrixProps {
  /**
   * Live audit log — the matrix only reacts to its length growing (a new
   * entry appended); it never renders log contents. RBAC for this component
   * is the same convention as ExecutiveMetricBar: the caller (ExecutiveVault)
   * is responsible for only mounting it when isExecutive(currentUser) is
   * true — it is never conditionally hidden via CSS.
   */
  auditLog: AuditLogEntry[];
  dark: boolean;
}

const GRID_SIZE = 32;
const SPACING = 0.42;
const POINT_COUNT = GRID_SIZE * GRID_SIZE;
const RIPPLE_DURATION = 1.6; // seconds

/**
 * The dense point-cloud itself. Lives inside <Canvas> — useFrame only works
 * in a component actually rendered as a Canvas child, never in the outer
 * component that creates the Canvas.
 */
function ParticleGrid({
  color, rippleStartRef,
}: {
  color: string; rippleStartRef: React.MutableRefObject<number>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const pointsRef = useRef<THREE.Points>(null);

  // Static isometric grid — computed once. Ripple/idle motion below only
  // ever displaces Y relative to this, never accumulates drift into it.
  const basePositions = useMemo(() => {
    const arr = new Float32Array(POINT_COUNT * 3);
    let i = 0;
    for (let ix = 0; ix < GRID_SIZE; ix++) {
      for (let iz = 0; iz < GRID_SIZE; iz++) {
        arr[i * 3] = (ix - (GRID_SIZE - 1) / 2) * SPACING;
        arr[i * 3 + 1] = 0;
        arr[i * 3 + 2] = (iz - (GRID_SIZE - 1) / 2) * SPACING;
        i++;
      }
    }
    return arr;
  }, []);

  // The live, mutated-in-place buffer the GPU actually reads. Same length
  // and X/Z as basePositions; only Y is touched, every frame, in place —
  // no per-frame array allocation.
  const livePositions = useMemo(() => basePositions.slice(), [basePositions]);

  useFrame(({ clock }) => {
    // Directive 5 — very slow, continuous ambient rotation.
    if (groupRef.current) groupRef.current.rotation.y += 0.0008;

    const t = clock.getElapsedTime();
    const now = performance.now() / 1000; // wall-clock, matches how rippleStartRef is set
    const sinceRipple = now - rippleStartRef.current;
    const rippleActive = rippleStartRef.current > 0 && sinceRipple < RIPPLE_DURATION;

    for (let i = 0; i < POINT_COUNT; i++) {
      const bx = basePositions[i * 3];
      const bz = basePositions[i * 3 + 2];
      let y: number;
      if (rippleActive) {
        // Directive 4 — a wave radiating outward from the origin, decaying
        // over RIPPLE_DURATION, triggered by a new audit log entry.
        const dist = Math.sqrt(bx * bx + bz * bz);
        const decay = 1 - sinceRipple / RIPPLE_DURATION;
        y = Math.sin(dist * 2.2 - sinceRipple * 6) * 0.32 * decay;
      } else {
        // Bare idle shimmer, an order of magnitude subtler than the ripple.
        y = Math.sin(t * 0.4 + bx * 0.5 + bz * 0.5) * 0.02;
      }
      livePositions[i * 3 + 1] = y;
    }

    const attr = pointsRef.current?.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (attr) attr.needsUpdate = true;
  });

  return (
    <group ref={groupRef}>
      <points ref={pointsRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[livePositions, 3]} />
        </bufferGeometry>
        {/* Monochrome, unlit — no bloom, no gradients, no post-processing. */}
        <pointsMaterial color={color} size={0.035} sizeAttenuation transparent opacity={0.75} />
      </points>
    </group>
  );
}

export default function ActivityMatrix({ auditLog, dark }: ActivityMatrixProps) {
  const rippleStartRef = useRef(0);
  const prevCountRef = useRef(auditLog.length);

  // Directive 4 — a real, data-driven trigger: fires only when the log
  // actually grew (a new entry appended), never on every render.
  useEffect(() => {
    if (auditLog.length > prevCountRef.current) {
      rippleStartRef.current = performance.now() / 1000;
    }
    prevCountRef.current = auditLog.length;
  }, [auditLog]);

  // zinc-500 in dark mode, zinc-700 in light mode — both are within the
  // monochrome palette this task specifies, tuned so the dots stay visible
  // against either theme's actual background (the canvas itself is
  // transparent, see gl={{ alpha: true }} below).
  const color = dark ? '#71717a' : '#3f3f46';

  return (
    // Explicit click-through isolation at the source, not only relied on
    // from the caller's wrapper: ExecutiveVault.tsx already sets
    // pointer-events-none on the div it mounts this component into, but
    // that alone depends on pointer-events correctly inheriting down
    // through whatever <Canvas> renders internally. Setting it again here,
    // directly on the div enclosing <Canvas>, means this component is
    // click-through-safe on its own, regardless of how any future caller
    // chooses to wrap it.
    <div className="w-full h-full pointer-events-none">
      <Canvas camera={{ position: [6, 5, 8], fov: 45 }} gl={{ alpha: true }}>
        <ParticleGrid color={color} rippleStartRef={rippleStartRef} />
      </Canvas>
    </div>
  );
}
