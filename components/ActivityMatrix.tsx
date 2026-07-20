'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { AuditLogEntry } from '../lib/data';
import { COMMAND_PALETTE_EVENT } from './CommandPalette';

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
  /**
   * OBS-02 — caller-driven pause (e.g. ExecutiveVault flips this true for
   * one frame around a sub-tab switch). Combined with this component's own
   * tab-visibility and Command Palette signals below; any one of the three
   * being "paused" stops the useFrame loop.
   */
  isPaused?: boolean;
}

// Bumped from the prior 32x32 (1024 points) to 48x48 (2304 points) for
// directive 2's "dense, high-resolution... microscopic" field, while
// SPACING shrinks proportionally so the overall footprint stays ~13 units
// across either way — the grid gets finer-grained, not bigger.
const GRID_SIZE = 48;
const SPACING = 0.28;
const POINT_COUNT = GRID_SIZE * GRID_SIZE;
const PULSE_DURATION = 1.4; // seconds
const PULSE_RADIUS = 3.2;   // world units — how far the localized pulse reaches

interface PulseState {
  x: number;
  z: number;
  startedAt: number; // wall-clock seconds (performance.now() / 1000)
}

/** Deterministic string -> [0, 1) — same log entry id always pulses from the same spot. */
function hashToUnit(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return (Math.abs(hash) % 1000) / 1000;
}

/**
 * The dense point-cloud itself. Lives inside <Canvas> — useFrame only works
 * in a component actually rendered as a Canvas child, never in the outer
 * component that creates the Canvas.
 */
function ParticleGrid({
  color, pulseRef, isAnimatingRef,
}: {
  color: string; pulseRef: React.MutableRefObject<PulseState | null>; isAnimatingRef: React.MutableRefObject<boolean>;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.PointsMaterial>(null);

  // Static isometric grid — computed once. Pulse/idle motion below only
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
    // Task 3 — performance governor: skip all rotation/pulse math (not
    // merely stop updating the visuals) whenever the tab is hidden or a
    // global modal (e.g. the Command Palette) is open. This is an early
    // return before the per-point loop below, so it genuinely stops the
    // work from hitting the main thread rather than computing it and
    // discarding the result.
    if (!isAnimatingRef.current) return;

    // Directive 4 — very slow, continuous ambient rotation.
    if (groupRef.current) groupRef.current.rotation.y += 0.0008;

    const t = clock.getElapsedTime();
    const now = performance.now() / 1000; // wall-clock, matches how pulseRef is set
    const pulse = pulseRef.current;
    const sincePulse = pulse ? now - pulse.startedAt : Infinity;
    const pulseActive = pulse !== null && sincePulse < PULSE_DURATION;
    const pulseDecay = pulseActive ? 1 - sincePulse / PULSE_DURATION : 0;

    for (let i = 0; i < POINT_COUNT; i++) {
      const bx = basePositions[i * 3];
      const bz = basePositions[i * 3 + 2];
      // Bare idle shimmer, always present — an order of magnitude subtler
      // than the pulse, and independent of it.
      let y = Math.sin(t * 0.4 + bx * 0.5 + bz * 0.5) * 0.015;

      if (pulseActive && pulse) {
        // Directive 3 — localized: only nodes within PULSE_RADIUS of the
        // epicenter react at all, with linear falloff by distance, rather
        // than a wave that crosses the entire field.
        const dx = bx - pulse.x;
        const dz = bz - pulse.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist < PULSE_RADIUS) {
          const localFalloff = 1 - dist / PULSE_RADIUS;
          y += Math.sin(dist * 3 - sincePulse * 8) * 0.4 * localFalloff * pulseDecay;
        }
      }

      livePositions[i * 3 + 1] = y;
    }

    const attr = pointsRef.current?.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (attr) attr.needsUpdate = true;

    // Directive 4 — size/opacity fluctuation synced to the pulse. Honest
    // limitation: THREE.PointsMaterial has one size/opacity for the whole
    // buffer — true per-vertex size would need a custom shader material,
    // which this task's "material honesty, zero post-processing" doctrine
    // argues against introducing for a background ambient layer. This
    // flashes the whole field's material subtly brighter/larger in sync
    // with the (already spatially localized) position pulse above, rather
    // than claiming genuine per-node material variation.
    if (materialRef.current) {
      materialRef.current.size = 0.022 + (pulseActive ? pulseDecay * 0.018 : 0);
      materialRef.current.opacity = 0.7 + (pulseActive ? pulseDecay * 0.25 : 0);
    }
  });

  return (
    <group ref={groupRef}>
      <points ref={pointsRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[livePositions, 3]} />
        </bufferGeometry>
        {/* Monochrome, unlit — no bloom, no gradients, no post-processing. */}
        <pointsMaterial ref={materialRef} color={color} size={0.022} sizeAttenuation transparent opacity={0.7} />
      </points>
    </group>
  );
}

export default function ActivityMatrix({ auditLog, dark, isPaused = false }: ActivityMatrixProps) {
  const pulseRef = useRef<PulseState | null>(null);
  const prevCountRef = useRef(auditLog.length);

  // Task 3/OBS-02 — Constellation Performance Governance. Three independent
  // signals all gate the same ref: tab visibility (native
  // `visibilitychange`), whether a global modal/drawer (the Command
  // Palette) is open, and the caller-driven `isPaused` prop (ExecutiveVault
  // flips this for one frame around a Vault sub-tab switch). Each is synced
  // into the combined ref by its own effect/listener rather than derived
  // once, so any one of them updating alone is immediately correct without
  // the others having to stay in lockstep.
  const tabVisibleRef = useRef(typeof document !== 'undefined' ? !document.hidden : true);
  const paletteClosedRef = useRef(true);
  const notPausedByCallerRef = useRef(!isPaused);
  const isAnimatingRef = useRef(true);

  function syncAnimating() {
    isAnimatingRef.current = tabVisibleRef.current && paletteClosedRef.current && notPausedByCallerRef.current;
  }

  useEffect(() => {
    notPausedByCallerRef.current = !isPaused;
    syncAnimating();
  }, [isPaused]);

  useEffect(() => {
    function handleVisibilityChange() {
      tabVisibleRef.current = !document.hidden;
      syncAnimating();
    }

    function handlePaletteToggle(e: Event) {
      const isPaletteOpen = (e as CustomEvent<boolean>).detail;
      paletteClosedRef.current = !isPaletteOpen;
      syncAnimating();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener(COMMAND_PALETTE_EVENT, handlePaletteToggle);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener(COMMAND_PALETTE_EVENT, handlePaletteToggle);
    };
  }, []);

  // Directive 3 — a real, data-driven trigger: fires only when the log
  // actually grew (a new entry appended), never on every render. The
  // epicenter is derived from the newest entry's id (deterministic, no
  // Math.random() needed for something this cosmetic) and kept within the
  // grid's bounds so the pulse is always visible, not off in empty space.
  useEffect(() => {
    if (auditLog.length > prevCountRef.current) {
      const newest = auditLog[auditLog.length - 1];
      const seed = newest ? hashToUnit(newest.id) : 0;
      const halfExtent = ((GRID_SIZE - 1) / 2) * SPACING;
      const angle = seed * Math.PI * 2;
      const radius = halfExtent * 0.6;
      pulseRef.current = {
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        startedAt: performance.now() / 1000,
      };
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
    // directly on the div enclosing <Canvas> — as an absolute layer pinned
    // to its positioned parent's box (ExecutiveVault's `fixed inset-0`
    // wrapper) rather than depending on w-full/h-full flow sizing — means
    // this component is click-through-safe and full-bleed on its own,
    // regardless of how any future caller chooses to wrap it.
    <div className="absolute inset-0 z-0 pointer-events-none">
      {/* Belt-and-suspenders: the wrapper div's pointer-events-none class
          above should already cascade down (pointer-events is CSS-
          inherited), but setting it again as an inline style directly on
          the element R3F actually renders removes any dependency on that
          inheritance chain holding up — this is the highest-specificity,
          most direct place to guarantee it. */}
      <Canvas style={{ pointerEvents: 'none' }} camera={{ position: [6, 5, 8], fov: 45 }} gl={{ alpha: true }}>
        <ParticleGrid color={color} pulseRef={pulseRef} isAnimatingRef={isAnimatingRef} />
      </Canvas>
    </div>
  );
}
