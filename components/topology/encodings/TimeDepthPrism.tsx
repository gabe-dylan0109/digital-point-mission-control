'use client';

import { useMemo } from 'react';
import { Billboard, Line, Text } from '@react-three/drei';
import type { TopologyNode } from '../../../types/topology';
import { radius } from '../../../lib/topology/derive';
import { TOPO } from '../TopologyCanvas';

/**
 * ENCODING 01 — TIME-DEPTH PRISM.
 *
 * Answers "what is late and how bad is it" without reading a label:
 *   X = due date (left of the NOW plane is overdue)
 *   Y = priority height (higher = more urgent)
 *   Z = department lane
 * Overdue nodes are forced to rose, so lateness reads as colour AND position.
 *
 * PATH NOTE: specified as `src/components/topology/encodings/…`; placed under
 * `components/` — this project has no `src/`. See types/topology.ts.
 *
 * DERIVE DISCIPLINE: this file imports `radius` from lib/topology/derive and
 * recomputes NOTHING. coherence/emissive/pulseHz are consumed by the shell via
 * the same module. `radius` is needed here only to anchor drop lines to the
 * BOTTOM of each orb rather than its centre.
 */

// ── Spatial contract constants ─────────────────────────────────────────────
/** Y height per priority. Non-linear on purpose: critical must tower. */
const PRIORITY_Y: Record<TopologyNode['priority'], number> = {
  low: 0.9,
  medium: 2.1,
  high: 3.6,
  critical: 5.2,
};

/** Z spacing between department lanes. */
const LANE_SPACING = 2.6;

/** World units the dated X range spans. */
const X_SPAN = 26;

/** Gap between the dated field's right edge and the UNDATED holding band. */
const UNDATED_GAP = 4.5;

const DAY_MS = 86400000;

export interface DateWindow {
  /** Days before today the window opens. Positive number. */
  pastDays: number;
  /** Days after today the window closes. */
  futureDays: number;
}

export const DEFAULT_DATE_WINDOW: DateWindow = { pastDays: 30, futureDays: 60 };

function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Parses an ISO date to a day-aligned epoch, or null. NEVER defaults. */
function parseDay(iso: string | null): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export interface PrismLayout {
  positions: Record<string, [number, number, number]>;
  /** Ordered lane list, derived ONLY from the nodes supplied. */
  lanes: { departmentId: string; departmentName: string; z: number }[];
  /** World X of the NOW plane. */
  nowX: number;
  /** World X where the UNDATED band sits. */
  undatedX: number;
  /** Half-extent of the dated field on X, for axis labels. */
  minX: number;
  maxX: number;
  /** Half-extent on Z, for the NOW plane's width. */
  laneMinZ: number;
  laneMaxZ: number;
  datedCount: number;
  undatedCount: number;
}

/**
 * Computes the full prism layout.
 *
 * Pure and memoisable: same nodes + same window in, same positions out. The
 * shell animates between successive outputs, so this never needs to know that
 * a transition is happening.
 */
export function useTimeDepthLayout(
  nodes: TopologyNode[],
  window: DateWindow
): PrismLayout {
  return useMemo(() => {
    const today = startOfToday();

    // ── Z LANES ─────────────────────────────────────────────────────────
    // SECURITY: derived from the FILTERED node array only. Building lanes
    // from a static department list would render an empty "Executive Ops"
    // lane to a Tier 2 viewer — disclosing the existence of a department
    // whose tasks RLS just withheld. A lane exists here if and only if the
    // viewer actually received a node in it.
    const laneMap = new Map<string, string>();
    for (const n of nodes) {
      if (!laneMap.has(n.departmentId)) laneMap.set(n.departmentId, n.departmentName);
    }
    const laneIds = Array.from(laneMap.keys()).sort();
    const laneCount = laneIds.length;
    const lanes = laneIds.map((departmentId, i) => ({
      departmentId,
      departmentName: laneMap.get(departmentId) ?? departmentId,
      // Centred on z=0 so the field stays balanced regardless of lane count.
      z: (i - (laneCount - 1) / 2) * LANE_SPACING,
    }));
    const laneZ = new Map(lanes.map(l => [l.departmentId, l.z]));

    // ── X DOMAIN ────────────────────────────────────────────────────────
    // Window first, then clamped to actual data extent with 10% padding, so
    // a board whose work all sits inside two weeks does not render as a thin
    // stripe in the middle of a 90-day span.
    const days = nodes
      .map(n => parseDay(n.dueDate))
      .filter((d): d is number => d !== null);

    let domainMin = today - window.pastDays * DAY_MS;
    let domainMax = today + window.futureDays * DAY_MS;

    if (days.length > 0) {
      const dataMin = Math.min(...days);
      const dataMax = Math.max(...days);
      // Clamp INWARD to data, but always keep today inside the domain — the
      // NOW plane must remain on screen even if every task is in the future.
      domainMin = Math.min(Math.max(domainMin, dataMin), today);
      domainMax = Math.max(Math.min(domainMax, dataMax), today);

      const pad = (domainMax - domainMin) * 0.1 || DAY_MS;
      domainMin -= pad;
      domainMax += pad;
    }

    // Degenerate domain (all tasks due the same day) would divide by zero.
    const domainSpan = Math.max(domainMax - domainMin, DAY_MS);

    const minX = -X_SPAN / 2;
    const maxX = X_SPAN / 2;
    const toX = (day: number) =>
      minX + ((day - domainMin) / domainSpan) * X_SPAN;

    const nowX = toX(today);
    const undatedX = maxX + UNDATED_GAP;

    // ── PLACEMENT + COLLISION AVOIDANCE ─────────────────────────────────
    const positions: Record<string, [number, number, number]> = {};
    const occupied: { x: number; y: number; z: number; r: number }[] = [];
    const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

    let datedCount = 0;
    let undatedCount = 0;

    for (const node of nodes) {
      const day = parseDay(node.dueDate);

      // GUARDRAIL: a null due_date is NEVER coerced to today or created_at.
      // It routes to the UNDATED band, which is visually separated from the
      // dated field so it cannot be misread as "due now".
      const baseX = day === null ? undatedX : toX(day);
      if (day === null) undatedCount += 1; else datedCount += 1;

      const y = PRIORITY_Y[node.priority] ?? PRIORITY_Y.medium;
      const baseZ = laneZ.get(node.departmentId) ?? 0;
      const r = radius(node);

      // Deterministic golden-angle spiral offset, seeded on the node id, for
      // any node landing within one radius of an already-placed node. Golden
      // angle because successive offsets never repeat a direction — a fixed
      // step would stack colliding nodes into a visible line.
      let x = baseX;
      let z = baseZ;
      let attempt = 0;
      const seed = hashId(node.id);

      while (
        attempt < 12 &&
        occupied.some(o => {
          const dx = o.x - x;
          const dz = o.z - z;
          const dy = o.y - y;
          // Same Y band only — nodes at different priorities are already
          // visually separated and must not be pushed apart.
          if (Math.abs(dy) > 0.01) return false;
          return Math.sqrt(dx * dx + dz * dz) < (o.r + r) * 0.9;
        })
      ) {
        attempt += 1;
        const angle = (seed % 360) * (Math.PI / 180) + GOLDEN_ANGLE * attempt;
        const dist = (r + 0.18) * Math.sqrt(attempt) * 1.15;
        x = baseX + Math.cos(angle) * dist;
        z = baseZ + Math.sin(angle) * dist;
      }

      occupied.push({ x, y, z, r });
      positions[node.id] = [x, y, z];
    }

    const laneZs = lanes.map(l => l.z);
    return {
      positions,
      lanes,
      nowX,
      undatedX,
      minX,
      maxX,
      laneMinZ: laneZs.length ? Math.min(...laneZs) : 0,
      laneMaxZ: laneZs.length ? Math.max(...laneZs) : 0,
      datedCount,
      undatedCount,
    };
  }, [nodes, window]);
}

/** FNV-1a. Deterministic so a node's collision offset never reshuffles. */
function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Overdue forces rose; otherwise status drives hue. */
export function prismColorFor(node: TopologyNode): string {
  if (node.isOverdue) return TOPO.rose;
  switch (node.status) {
    case 'backlog': return TOPO.muted;
    case 'in_progress': return TOPO.cyan;
    case 'review': return TOPO.indigo;
    case 'deployed': return TOPO.emerald;
  }
}

/**
 * Scene furniture for the prism: NOW plane, drop lines, axis labels.
 *
 * Passed as `children` to TopologyCanvas so the shell keeps ownership of
 * camera, fog, grid and bloom while the encoding owns everything spatial.
 */
export function TimeDepthPrism({
  nodes,
  layout,
}: {
  nodes: TopologyNode[];
  layout: PrismLayout;
}) {
  const { positions, lanes, nowX, undatedX, minX, maxX, laneMinZ, laneMaxZ } = layout;

  const planeDepth = Math.max(laneMaxZ - laneMinZ + LANE_SPACING * 1.5, LANE_SPACING * 2);
  const planeCenterZ = (laneMinZ + laneMaxZ) / 2;
  const PLANE_HEIGHT = PRIORITY_Y.critical + 1.6;

  return (
    <>
      {/* ── NOW PLANE ───────────────────────────────────────────────────
          Vertical amber wall at x = today. Everything to its LEFT is
          overdue. 10% opacity so it reads as a boundary without occluding
          the nodes behind it. DoubleSide because the camera orbits freely
          and a single-sided plane would vanish from half the orbit. */}
      <mesh
        position={[nowX, PLANE_HEIGHT / 2, planeCenterZ]}
        rotation={[0, Math.PI / 2, 0]}
      >
        <planeGeometry args={[planeDepth, PLANE_HEIGHT]} />
        <meshStandardMaterial
          color={TOPO.amber}
          transparent
          opacity={0.1}
          side={2}
          depthWrite={false}
        />
      </mesh>

      {/* Bright base edge at y=0 — anchors the plane to the floor and gives
          the eye a hard "today" reference on the ground itself. */}
      <Line
        points={[
          [nowX, 0.005, planeCenterZ - planeDepth / 2],
          [nowX, 0.005, planeCenterZ + planeDepth / 2],
        ]}
        color={TOPO.amber}
        lineWidth={2}
      />

      <Billboard position={[nowX, PLANE_HEIGHT + 0.5, planeCenterZ]}>
        <Text
          fontSize={0.34}
          color={TOPO.amber}
          anchorX="center"
          anchorY="middle"
          outlineWidth={0.02}
          outlineColor={TOPO.bg}
        >
          NOW
        </Text>
      </Billboard>

      {/* ── DROP LINES ──────────────────────────────────────────────────
          From the BOTTOM of each orb to the floor, terminating in a floor
          cross-hair. Mandatory for depth perception: without them a node's
          height and its distance from the camera are visually
          indistinguishable in a perspective projection. */}
      {nodes.map(node => {
        const p = positions[node.id];
        if (!p) return null;
        const [x, y, z] = p;
        const r = radius(node);
        const tint = node.isOverdue ? TOPO.rose : TOPO.grid;
        const CROSS = 0.16;

        return (
          <group key={`drop-${node.id}`}>
            <Line
              points={[[x, Math.max(y - r, 0), z], [x, 0, z]]}
              color={tint}
              lineWidth={1}
              transparent
              opacity={0.42}
            />
            {/* Floor cross-hair — pins the drop line to an exact spot on the
                grid, which a bare line endpoint does not. */}
            <Line
              points={[[x - CROSS, 0.004, z], [x + CROSS, 0.004, z]]}
              color={tint}
              lineWidth={1}
              transparent
              opacity={0.75}
            />
            <Line
              points={[[x, 0.004, z - CROSS], [x, 0.004, z + CROSS]]}
              color={tint}
              lineWidth={1}
              transparent
              opacity={0.75}
            />
          </group>
        );
      })}

      {/* ── AXIS LABELS ─────────────────────────────────────────────────
          sizeAttenuation is left ON (drei default) but the fontSize is small
          and the camera auto-fits, so these stay legible without competing
          with node labels. */}
      <Billboard position={[minX - 0.6, 0.55, planeCenterZ]}>
        <Text fontSize={0.26} color={TOPO.rose} anchorX="right" anchorY="middle"
              outlineWidth={0.016} outlineColor={TOPO.bg}>
          OVERDUE
        </Text>
      </Billboard>

      <Billboard position={[maxX + 0.6, 0.55, planeCenterZ]}>
        <Text fontSize={0.26} color={TOPO.muted} anchorX="left" anchorY="middle"
              outlineWidth={0.016} outlineColor={TOPO.bg}>
          DUE LATER
        </Text>
      </Billboard>

      {/* ── DEPARTMENT LANES ────────────────────────────────────────────
          One label per lane PRESENT IN THE DATA. No lane is drawn for a
          department the viewer received no nodes from — see the security
          note in useTimeDepthLayout. */}
      {lanes.map(lane => (
        <Billboard key={lane.departmentId} position={[minX - 1.9, 0.2, lane.z]}>
          <Text fontSize={0.2} color={TOPO.grid} anchorX="right" anchorY="middle"
                outlineWidth={0.014} outlineColor={TOPO.bg}>
            {lane.departmentName}
          </Text>
        </Billboard>
      ))}

      {lanes.length > 0 && (
        <Billboard position={[minX - 1.9, 0.2, laneMaxZ + LANE_SPACING * 0.9]}>
          <Text fontSize={0.17} color={TOPO.blue} anchorX="right" anchorY="middle"
                outlineWidth={0.014} outlineColor={TOPO.bg}>
            DEPARTMENT LANES
          </Text>
        </Billboard>
      )}

      {/* ── UNDATED BAND ────────────────────────────────────────────────
          Only drawn when something is actually undated — an empty labelled
          band would imply a category that has no members. */}
      {layout.undatedCount > 0 && (
        <>
          <Line
            points={[
              [undatedX, 0.005, planeCenterZ - planeDepth / 2],
              [undatedX, 0.005, planeCenterZ + planeDepth / 2],
            ]}
            color={TOPO.muted}
            lineWidth={1}
            dashed
            dashSize={0.25}
            gapSize={0.2}
          />
          <Billboard position={[undatedX, PRIORITY_Y.critical + 0.9, planeCenterZ]}>
            <Text fontSize={0.24} color={TOPO.muted} anchorX="center" anchorY="middle"
                  outlineWidth={0.016} outlineColor={TOPO.bg}>
              UNDATED
            </Text>
          </Billboard>
        </>
      )}
    </>
  );
}

export default TimeDepthPrism;
