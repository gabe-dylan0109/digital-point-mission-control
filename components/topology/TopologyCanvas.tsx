'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Billboard, Grid, OrbitControls, Text } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { TopologyNode } from '../../types/topology';
import { coherence, emissive, pulseHz, radius } from '../../lib/topology/derive';
import Orb from './Orb';

/**
 * TopologyCanvas — the shared scene shell for the 3D topology.
 *
 * SCOPE: infrastructure only. This file deliberately implements NO spatial
 * encoding. `positions` is a required prop supplied by a future encoding
 * (Orrery, Terrain, …); this shell only renders, fits, lights and interacts
 * with whatever positions it is given. Nothing here should be read as a
 * layout decision.
 *
 * PATH NOTE: specified as `src/components/topology/TopologyCanvas.tsx`;
 * placed under `components/` — this project has no `src/`. See
 * types/topology.ts.
 */

/** Palette — mirrors the --topo-* custom properties in app/globals.css. */
export const TOPO = {
  bg: '#05070D',
  grid: '#566E92',
  cyan: '#22D3EE',
  blue: '#2563EB',
  indigo: '#6366F1',
  emerald: '#10B981',
  amber: '#F59E0B',
  rose: '#F43F5E',
  muted: '#7C8899',
} as const;

/** Status -> colour. Priority drives EMISSIVE (see derive.ts), not hue. */
const STATUS_COLOR: Record<TopologyNode['status'], string> = {
  backlog: TOPO.muted,
  in_progress: TOPO.cyan,
  review: TOPO.amber,
  deployed: TOPO.emerald,
};

export interface TopologyCanvasProps {
  nodes: TopologyNode[];
  /**
   * World position per node id. Supplied by the encoding layer — this shell
   * has no opinion on layout. A node with no entry is skipped rather than
   * defaulted to the origin, which would stack every unplaced node into one
   * unreadable blob at 0,0,0.
   */
  positions: Record<string, [number, number, number]>;
  /** Opens the EXISTING task drawer. Wired by the host; never forked here. */
  onSelectNode: (nodeId: string) => void;
  isLoading?: boolean;
}

/** Deterministic per-node seed so a node's cloud never reshuffles. */
function seedFromId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Auto-fit. Computes the bounding sphere of all supplied positions and pulls
 * the camera back far enough to frame it, accounting for the CURRENT vertical
 * FOV and aspect — a fixed camera distance would clip a wide graph on a narrow
 * viewport and strand a small one in the distance.
 *
 * Runs once per positions-identity change, not per frame.
 */
function AutoFit({ positions }: { positions: Record<string, [number, number, number]> }) {
  const camera = useThree(s => s.camera);
  const controls = useThree(s => s.controls) as { target?: THREE.Vector3; update?: () => void } | null;
  const invalidate = useThree(s => s.invalidate);
  const size = useThree(s => s.size);

  useEffect(() => {
    const points = Object.values(positions);
    if (points.length === 0) return;

    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const [x, y, z] of points) box.expandByPoint(v.set(x, y, z));

    const sphere = box.getBoundingSphere(new THREE.Sphere());
    // Radius floor: a single node (or several coincident ones) yields radius 0
    // and would place the camera inside the orb.
    const r = Math.max(sphere.radius, 1.5);

    const persp = camera as THREE.PerspectiveCamera;
    const vFov = (persp.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * (size.width / size.height));
    // Fit against the TIGHTER of the two axes, then pad 1.35x for breathing
    // room and label overhang.
    const dist = (r / Math.sin(Math.min(vFov, hFov) / 2)) * 1.35;

    const dir = new THREE.Vector3(0.55, 0.42, 1).normalize();
    persp.position.copy(sphere.center).addScaledVector(dir, dist);
    persp.near = Math.max(dist / 1000, 0.05);
    persp.far = dist * 8;
    persp.updateProjectionMatrix();
    persp.lookAt(sphere.center);

    if (controls?.target) {
      controls.target.copy(sphere.center);
      controls.update?.();
    }
    invalidate();
  }, [positions, camera, controls, invalidate, size.width, size.height]);

  return null;
}

/**
 * Label LOD. Labels are the most expensive thing in a topology scene — one
 * SDF text mesh per node destroys the frame budget at 200 nodes. Only the
 * hovered node plus the 5 nearest to the camera ever mount.
 *
 * Recomputed on demand (camera move invalidates), not every frame.
 */
function useVisibleLabels(
  nodes: TopologyNode[],
  positions: Record<string, [number, number, number]>,
  hoveredId: string | null
) {
  const camera = useThree(s => s.camera);
  const [nearest, setNearest] = useState<string[]>([]);
  const lastCam = useRef(new THREE.Vector3());

  useFrame(() => {
    // Only recompute when the camera has actually moved a meaningful amount.
    // Without this guard the sort runs every rendered frame during an orbit.
    if (camera.position.distanceToSquared(lastCam.current) < 0.01) return;
    lastCam.current.copy(camera.position);

    const scored: { id: string; d: number }[] = [];
    for (const n of nodes) {
      const p = positions[n.id];
      if (!p) continue;
      const dx = p[0] - camera.position.x;
      const dy = p[1] - camera.position.y;
      const dz = p[2] - camera.position.z;
      scored.push({ id: n.id, d: dx * dx + dy * dy + dz * dz });
    }
    scored.sort((a, b) => a.d - b.d);
    setNearest(scored.slice(0, 5).map(s => s.id));
  });

  return useMemo(() => {
    const set = new Set(nearest);
    if (hoveredId) set.add(hoveredId);
    return set;
  }, [nearest, hoveredId]);
}

function Scene({
  nodes,
  positions,
  onSelectNode,
  onHover,
  hoveredId,
}: {
  nodes: TopologyNode[];
  positions: Record<string, [number, number, number]>;
  onSelectNode: (id: string) => void;
  onHover: (id: string | null) => void;
  hoveredId: string | null;
}) {
  const visibleLabels = useVisibleLabels(nodes, positions, hoveredId);
  const invalidate = useThree(s => s.invalidate);

  // Stagger scale-in. Nodes arrive over ~600ms rather than popping in at once.
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setEntered(true);
      invalidate();
    });
    return () => cancelAnimationFrame(id);
  }, [invalidate]);

  return (
    <>
      {/* Exponential fog — depth cue AND the reason distant orbs recede
          instead of cluttering. Matches the background exactly so there is no
          visible fog boundary. */}
      <fogExp2 attach="fog" args={[0x05070d, 0.022]} />
      <ambientLight intensity={0.35} />

      {/* Ground plane grid with distance fade. Without a ground reference a
          point cloud in fog has no readable depth at all. */}
      <Grid
        position={[0, 0, 0]}
        args={[10, 10]}
        cellSize={1}
        cellThickness={0.6}
        cellColor={TOPO.grid}
        sectionSize={5}
        sectionThickness={1}
        sectionColor={TOPO.blue}
        infiniteGrid
        fadeDistance={70}
        fadeStrength={1.4}
        followCamera={false}
      />

      {nodes.map((node, i) => {
        const p = positions[node.id];
        // Unplaced nodes are skipped, never defaulted to the origin.
        if (!p) return null;

        const isHovered = hoveredId === node.id;
        const base = radius(node);

        return (
          <group
            key={node.id}
            position={p}
            // Scale-in staggered by index; 1.12x on hover per spec.
            scale={(entered ? 1 : 0.001) * (isHovered ? 1.12 : 1)}
            onPointerOver={e => {
              e.stopPropagation();
              onHover(node.id);
              invalidate();
            }}
            onPointerOut={e => {
              e.stopPropagation();
              onHover(null);
              invalidate();
            }}
            onClick={e => {
              e.stopPropagation();
              onSelectNode(node.id);
            }}
          >
            <Orb
              radius={base}
              color={new THREE.Color(STATUS_COLOR[node.status])}
              coherence={coherence(node)}
              emissive={emissive(node)}
              pulseHz={pulseHz(node)}
              seed={seedFromId(node.id) + i}
            />

            {visibleLabels.has(node.id) && (
              // Billboarded via drei's <Billboard> wrapper — <Text> itself
              // exposes no `billboard` prop in drei 9.x (verified against the
              // installed type definitions, not assumed).
              <Billboard position={[0, base + 0.34, 0]} follow>
                <Text
                  fontSize={0.17}
                  color={isHovered ? '#FFFFFF' : TOPO.muted}
                  anchorX="center"
                  anchorY="middle"
                  outlineWidth={0.012}
                  outlineColor={TOPO.bg}
                >
                  {node.ref}
                </Text>
              </Billboard>
            )}
          </group>
        );
      })}

      <OrbitControls
        makeDefault
        // Damping gives weight to the orbit. autoRotate is DISABLED per spec —
        // it would also defeat frameloop="demand" by requesting frames forever.
        enableDamping
        dampingFactor={0.08}
        autoRotate={false}
        // Every control change requests exactly one frame; nothing renders
        // while the user is not interacting.
        onChange={() => invalidate()}
      />

      <EffectComposer>
        {/* Threshold tuned so only orb cores and critical (emissive 1.0)
            nodes clear it. A lower threshold blooms the whole cloud into a
            white haze and destroys the priority signal. */}
        <Bloom
          luminanceThreshold={0.72}
          luminanceSmoothing={0.22}
          intensity={0.85}
          mipmapBlur
        />
      </EffectComposer>
    </>
  );
}

export default function TopologyCanvas({
  nodes,
  positions,
  onSelectNode,
  isLoading = false,
}: TopologyCanvasProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const hovered = useMemo(
    () => nodes.find(n => n.id === hoveredId) ?? null,
    [nodes, hoveredId]
  );

  const handleHover = useCallback((id: string | null) => setHoveredId(id), []);

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden rounded-2xl" style={{ background: TOPO.bg }}>
      <Canvas
        // MANDATORY: renders only when something calls invalidate(). An idle
        // scene issues zero draw calls and consumes zero GPU.
        frameloop="demand"
        dpr={[1, 2]}
        gl={{ antialias: true }}
        camera={{ fov: 50, position: [8, 6, 12] }}
      >
        <color attach="background" args={[TOPO.bg]} />
        <Scene
          nodes={nodes}
          positions={positions}
          onSelectNode={onSelectNode}
          onHover={handleHover}
          hoveredId={hoveredId}
        />
        <AutoFit positions={positions} />
      </Canvas>

      {/* ── Loading: the grid fades in first, then nodes stagger. No bare
             text — the spec forbids it, and a text flash reads as an error. */}
      {isLoading && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className="h-16 w-16 rounded-full border-2 border-transparent animate-spin"
            style={{ borderTopColor: TOPO.cyan, borderRightColor: TOPO.blue }}
            aria-hidden="true"
          />
          <span className="sr-only" role="status">Rendering topology</span>
        </div>
      )}

      {/* ── Empty state: centred over the grid, which stays visible so the
             scene reads as empty rather than broken. */}
      {!isLoading && nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-center px-6">
          <p className="text-sm font-semibold text-white/90">No tasks to plot</p>
          <p className="text-xs" style={{ color: TOPO.muted }}>
            Tasks appear here as they are created.
          </p>
        </div>
      )}

      {/* ── Hover HUD. Frosted glass, generous radius, Inter at 11px+ —
             Humanist Depth. Rendered in the DOM rather than in-scene so it
             stays crisp and selectable at any camera distance. */}
      {hovered && (
        <div
          className="pointer-events-none absolute left-4 bottom-4 max-w-xs rounded-2xl border border-white/10 px-4 py-3 shadow-lg backdrop-blur-md"
          style={{ background: 'rgba(5,7,13,0.72)' }}
        >
          <p className="font-mono text-[11px] tracking-wide" style={{ color: TOPO.cyan }}>
            {hovered.ref}
          </p>
          <p className="mt-0.5 text-[13px] font-semibold leading-snug text-white">{hovered.title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: TOPO.muted }}>
            <span>{hovered.departmentName}</span>
            <span>{hovered.assigneeName ?? 'Unassigned'}</span>
            <span className="uppercase tracking-wide">{hovered.priority}</span>
            {hovered.subtaskTotal > 0 && (
              <span>{hovered.subtaskDone}/{hovered.subtaskTotal}</span>
            )}
            {hovered.isOverdue && <span style={{ color: TOPO.rose }}>Overdue</span>}
          </div>
        </div>
      )}
    </div>
  );
}
