'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Billboard, OrbitControls, Text } from '@react-three/drei';
import * as THREE from 'three';
import type { Task, User } from '../lib/types';
import { selectVisibleTasks, toDepartmentSlug, isExecutive, DEPARTMENT_LABELS } from '../lib/data';

/**
 * WORKLOAD TERRAIN — DP-3D-ENCODING-05.
 *
 * A zero-interaction executive overview for a wall display. Departments are
 * territories on the XZ ground plane; open task volume extrudes the terrain
 * upward as a Gaussian heightfield.
 *
 * ── THE TWO CHANNELS ARE INDEPENDENT, AND THAT IS THE WHOLE POINT ──────────
 *
 *   HEIGHT  <- open task count      (how much work is stacked up)
 *   HUE     <- overdue ratio        (how much of it is late)
 *
 * They are computed from different numerators and never touch. A tall blue
 * ridge is a big department that is on schedule. A low rose mound is a small
 * team that is drowning. If hue were derived from height those two would look
 * identical, and the view would say nothing a bar chart doesn't.
 *
 * `colorFor()` below takes ONLY an overdue ratio. It has no access to a height
 * value — not by convention, by signature.
 *
 * ── SCOPE ────────────────────────────────────────────────────────────────
 * Fully self-contained, and now the ONLY 3D view. It was written standalone
 * rather than on the former TopologyCanvas shell, whose contract was per-node
 * orbs plus a positions record — this encoding has no nodes, only one
 * aggregate mesh. That shell and its tree have since been deleted outright, so
 * this file has no 3D dependency beyond three.js, fiber and drei.
 *
 * No orbs, no drill-down, no hover HUD. Fully readable with no pointer.
 */

/**
 * Palette. Formerly mirrored TopologyCanvas's TOPO constant and the --topo-*
 * CSS custom properties; both are gone, so this is now the sole definition.
 */
const TERRAIN = {
  bg: '#05070D',
  blue: '#2563EB',
  cyan: '#22D3EE',
  rose: '#F43F5E',
  muted: '#7C8899',
} as const;

/** Grid resolution. 38x38 is the specified floor; 48 reads better at wall scale. */
const GRID = 48;
/** World extent of the ground plane, centred on the origin. */
const EXTENT = 60;
/** Peak height of the busiest department, in world units. */
const MAX_HEIGHT = 14;
/** Elevation between contour rings. MAX_HEIGHT/CONTOUR_INTERVAL = 7 bands. */
const CONTOUR_INTERVAL = 2;
/** Idle seconds before the camera returns to its default framing. */
const IDLE_RESET_MS = 60_000;
/** Default three-quarter elevated framing. */
const HOME_POS = new THREE.Vector3(46, 34, 46);
const HOME_TARGET = new THREE.Vector3(0, 3, 0);

/**
 * Label typeface. Served from public/, so the path is root-relative and NOT
 * an import — a bundler import would hash the filename and defeat the preload
 * below, which must reference the exact URL <Text> will request.
 *
 * Declared once rather than inlined at both call sites: drei caches per URL,
 * and two string literals that drift by a character would silently load and
 * cache the face twice.
 */
const MONO_FONT = '/fonts/JetBrainsMono-Regular.ttf';

/**
 * Glyph set to rasterise up front.
 *
 * Passed to <Text characters=...>, which is drei's supported preload hook — it
 * calls troika's preloadFont through a suspense boundary internally. drei v9
 * does NOT re-export preloadFont itself (verified against its typings), and
 * importing it from troika-three-text directly would bind this file to a
 * transitive dependency drei is free to swap.
 *
 * Without it, troika rasterises the SDF atlas lazily on first paint — on a
 * wall display that shows as labels popping in a beat after the terrain has
 * already drawn. Listing the glyphs up front moves that work into the
 * dynamic-import boundary, where the loading fallback is already on screen.
 *
 * Uppercase, digits, space and '&' cover every label this view can emit:
 * department names are .toUpperCase()'d, and 'Comms & PR' is the only label
 * carrying punctuation.
 */
const LABEL_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 &';

export interface DepartmentTerritory {
  slug: string;
  label: string;
  /** Open (not deployed) tasks visible to THIS caller. Drives height. */
  openCount: number;
  /** overdue / open, 0..1. Drives hue. NEVER height. */
  overdueRatio: number;
  /** Distinct assignees seen in the visible set. Drives sigma (spread). */
  headcount: number;
  anchor: [number, number];
}

/**
 * Risk hue. blue -> cyan -> rose.
 *
 * ⚠ THE SIGNATURE IS THE GUARDRAIL. This takes an overdue RATIO and nothing
 * else. There is deliberately no height/elevation/amplitude parameter, so the
 * prohibited coupling cannot be introduced by editing a call site — it would
 * require changing this function, which is a visible act.
 */
function colorFor(overdueRatio: number): THREE.Color {
  const r = Math.min(Math.max(overdueRatio, 0), 1);
  const blue = new THREE.Color(TERRAIN.blue);
  const cyan = new THREE.Color(TERRAIN.cyan);
  const rose = new THREE.Color(TERRAIN.rose);

  // Two-segment ramp. The midpoint sits at 0.35 rather than 0.5 because a
  // department with a third of its work overdue is already in trouble —
  // a linear ramp would leave it looking merely "warm".
  if (r <= 0.35) return blue.clone().lerp(cyan, r / 0.35);
  return cyan.clone().lerp(rose, (r - 0.35) / 0.65);
}

/**
 * Deterministic (x, z) anchors via a phyllotactic spiral.
 *
 * Deterministic and STABLE is the requirement: the same department must land
 * on the same patch of ground on every render, or the wall display appears to
 * rearrange itself for no reason. Index comes from a sorted slug list, so the
 * layout depends only on WHICH departments are present, not on fetch order.
 *
 * The golden angle spreads territories evenly without the visible rows and
 * columns a grid packing would produce — and without any two anchors landing
 * close enough for their Gaussians to merge into one unreadable ridge.
 */
function anchorFor(index: number, total: number): [number, number] {
  if (total <= 1) return [0, 0];
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  const radius = (EXTENT * 0.32) * Math.sqrt((index + 0.5) / total);
  const theta = index * GOLDEN;
  return [radius * Math.cos(theta), radius * Math.sin(theta)];
}

/**
 * Task[] -> territories.
 *
 * RLS-PARITY — governing policies on public.tasks, BOTH load-bearing here:
 *
 *   `tasks_select_scoped`            (permissive) — Tier 1 all rows;
 *                                     Tier 2/3 own department + assignee carve-out.
 *   `tasks_classification_tier1_only` (AS RESTRICTIVE) —
 *                                     `classification <> 'executive' OR get_user_tier() = 1`
 *
 * The RESTRICTIVE one is what satisfies "a Tier 2 session sees no territory for
 * a department holding only executive-classified tasks". RESTRICTIVE policies
 * AND with the permissive set rather than OR-ing into it, so an executive-
 * classified row is withheld from a non-Tier-1 caller even when
 * tasks_select_scoped would otherwise have granted it. Those rows therefore
 * never reach this file, cannot be counted, and the department produces no
 * anchor, no stem and no label anywhere in the scene graph. Verified by reading
 * the policy in 20260809120000_tasks_classification.sql, not assumed from the
 * column's existence.
 *
 * HOW NO AGGREGATE ESCAPES THAT POLICY, verified rather than asserted:
 *
 *   1. The ONLY input is the `tasks` prop, which reached the client through
 *      fetchTasks() — a plain `.select('*')` carrying no service-role key and
 *      no manual filter, so tasks_select_scoped alone decided those rows.
 *   2. That array is passed through selectVisibleTasks(currentUser, tasks)
 *      before anything is counted, applying the SAME tier rule the Kanban
 *      board applies. The terrain can never show a department the board hides.
 *   3. Every figure below — openCount, overdueCount, headcount — is a
 *      `.filter().length` or a Set size over that local array. There is no
 *      COUNT(*), no RPC, no second fetch, and no server aggregate anywhere in
 *      this file. Grep it: the string 'supabase' does not appear.
 *
 *   4. A department with zero VISIBLE tasks is omitted entirely — it never
 *      enters the returned array, so it has no anchor, contributes nothing to
 *      the heightfield, and renders no territory. It is NOT a flat plate at
 *      height 0. That distinction is the leak: a flat territory would confirm
 *      the department EXISTS and is idle, which is exactly the cross-silo fact
 *      Tier 2/3 must not learn. Absence discloses nothing.
 *
 * A server-side `SELECT department, count(*) FROM tasks GROUP BY department`
 * would have been simpler and would have leaked every department's existence
 * and volume to every tier, because RLS filters ROWS and an aggregate over
 * rows the caller cannot see still returns a number they should never have.
 */
export function buildTerritories(tasks: Task[], currentUser: User): DepartmentTerritory[] {
  // (2) — the tier gate, applied BEFORE any counting.
  const visible = selectVisibleTasks(currentUser, tasks);

  const today = new Date().toISOString().slice(0, 10);
  const byDept = new Map<string, { open: Task[]; overdue: number; people: Set<string> }>();

  for (const task of visible) {
    // Open = everything not yet deployed. Deployed work is finished and must
    // not keep a territory inflated after the fact.
    if (task.status === 'deployed') continue;

    // Defence in depth, NOT the boundary. tasks_classification_tier1_only
    // already withholds these rows at the database, so this should never
    // exclude anything for a correctly-configured instance. It exists because
    // the failure mode is silent and arithmetic: if that policy were ever
    // dropped, an executive-classified task would inflate a territory's height
    // and disclose its existence through elevation alone, with nothing on
    // screen to indicate anything was wrong.
    if (task.classification === 'executive' && !isExecutive(currentUser)) continue;

    const slug = toDepartmentSlug(task.department) ?? 'unassigned';
    const entry = byDept.get(slug) ?? { open: [], overdue: 0, people: new Set<string>() };
    entry.open.push(task);
    // Strictly BEFORE today — a task due today is not yet late.
    if (task.dueDate && task.dueDate < today) entry.overdue += 1;
    if (task.assigneeId) entry.people.add(task.assigneeId);
    byDept.set(slug, entry);
  }

  // Sorted by slug so anchor indices are stable across renders regardless of
  // Map insertion order (which follows fetch order, and therefore varies).
  const slugs = Array.from(byDept.keys()).sort();

  return slugs.map((slug, index) => {
    const entry = byDept.get(slug)!;
    return {
      slug,
      label: DEPARTMENT_LABELS[slug as keyof typeof DEPARTMENT_LABELS] ?? slug,
      openCount: entry.open.length,
      // Guarded: entry.open.length is >= 1 here (a slug only exists because a
      // task was pushed), but the guard documents that 0/0 is not a hue.
      overdueRatio: entry.open.length > 0 ? entry.overdue / entry.open.length : 0,
      // At least 1 — sigma is a divisor, and an unassigned department would
      // otherwise produce a zero-width spike or a division by zero.
      headcount: Math.max(entry.people.size, 1),
      anchor: anchorFor(index, slugs.length),
    };
  });
}

/** Amplitude normaliser — the busiest department always reaches MAX_HEIGHT. */
function peakOf(territories: DepartmentTerritory[]): number {
  return Math.max(...territories.map(t => t.openCount), 1);
}

/**
 * The heightfield, as ONE pure function.
 *
 * Extracted so the mesh, the contour lines and the label stems all sample the
 * SAME surface. Previously the mesh computed heights inline and the stems
 * re-derived a peak height independently — two expressions of one surface that
 * could drift apart, leaving a stem floating above or buried inside its own
 * summit.
 *
 * Returns the summed elevation and the dominant (controlling) territory at
 * that point, since both callers need the pair.
 */
function sampleHeight(
  x: number,
  z: number,
  territories: DepartmentTerritory[],
  peak: number
): { height: number; dominant: DepartmentTerritory | null } {
  let height = 0;
  let dominant: DepartmentTerritory | null = null;
  let dominantWeight = -1;

  for (const territory of territories) {
    const [ax, az] = territory.anchor;
    // sigma from headcount: a larger team spreads its workload over more
    // ground, so the same task count reads as a broad plateau rather than a
    // needle. Clamped so a 40-person department cannot flatten the map.
    const sigma = Math.min(4 + territory.headcount * 2.2, 14);
    const dx = x - ax;
    const dz = z - az;
    const falloff = Math.exp(-(dx * dx + dz * dz) / (2 * sigma * sigma));

    const amplitude = (territory.openCount / peak) * MAX_HEIGHT;
    const contribution = amplitude * falloff;

    height += contribution;
    if (contribution > dominantWeight) {
      dominantWeight = contribution;
      dominant = territory;
    }
  }

  return { height, dominant };
}

/**
 * CONTOUR LINES — faint emphasis at fixed elevation intervals.
 *
 * Marching squares over the same heightfield. For each cell and each level,
 * edges whose endpoints straddle the level are interpolated and the crossings
 * joined, producing true iso-elevation rings rather than decorative stripes.
 *
 * ⚠ COLOUR IS DELIBERATELY NEUTRAL AND CONSTANT ACROSS LEVELS.
 * Tinting contours by elevation would reintroduce exactly the height->hue
 * coupling this encoding forbids, through the back door — the surface would
 * still be risk-coloured while the lines quietly said something about height
 * in the same channel. A single faint grey keeps elevation in the GEOMETRY
 * (how many rings you cross) and risk in the COLOUR, which is the whole point.
 *
 * Rings are also what makes relative height readable with no pointer: counting
 * bands is possible from across a room; judging absolute elevation from a
 * wireframe silhouette is not.
 */
function ContourLines({ territories }: { territories: DepartmentTerritory[] }) {
  const geometry = useMemo(() => {
    const peak = peakOf(territories);
    const step = EXTENT / (GRID - 1);
    const half = EXTENT / 2;
    const points: number[] = [];

    // Cache the grid so each vertex is evaluated once rather than four times
    // (each interior vertex is a corner of four cells).
    const h: number[][] = [];
    for (let i = 0; i < GRID; i++) {
      h[i] = [];
      for (let j = 0; j < GRID; j++) {
        h[i][j] = sampleHeight(-half + i * step, -half + j * step, territories, peak).height;
      }
    }

    for (let level = CONTOUR_INTERVAL; level < MAX_HEIGHT; level += CONTOUR_INTERVAL) {
      for (let i = 0; i < GRID - 1; i++) {
        for (let j = 0; j < GRID - 1; j++) {
          const x0 = -half + i * step;
          const z0 = -half + j * step;
          const x1 = x0 + step;
          const z1 = z0 + step;

          // Corners, clockwise from the origin corner.
          const corners: [number, number, number][] = [
            [x0, z0, h[i][j]],
            [x1, z0, h[i + 1][j]],
            [x1, z1, h[i + 1][j + 1]],
            [x0, z1, h[i][j + 1]],
          ];

          const crossings: [number, number][] = [];
          for (let e = 0; e < 4; e++) {
            const [ax, az, ah] = corners[e];
            const [bx, bz, bh] = corners[(e + 1) % 4];
            // Strict inequality: a corner sitting exactly ON the level would
            // otherwise register as two crossings and emit a zero-length
            // segment.
            if ((ah - level) * (bh - level) >= 0) continue;
            const t = (level - ah) / (bh - ah);
            crossings.push([ax + (bx - ax) * t, az + (bz - az) * t]);
          }

          // 2 crossings = one segment. 4 = a saddle; both pairs are emitted,
          // which can pick the wrong pairing on an ambiguous cell but never
          // leaves a visible gap in the ring.
          for (let c = 0; c + 1 < crossings.length; c += 2) {
            points.push(crossings[c][0], level, crossings[c][1]);
            points.push(crossings[c + 1][0], level, crossings[c + 1][1]);
          }
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return geo;
  }, [territories]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color={TERRAIN.muted} transparent opacity={0.28} fog />
    </lineSegments>
  );
}

/**
 * The heightfield mesh.
 *
 * Height at each vertex is the SUM of every territory's Gaussian, so adjacent
 * departments blend into a continuous landscape rather than sitting as
 * separate disconnected bumps. Vertex colour is taken from the territory with
 * the greatest contribution AT THAT VERTEX — the "controlling" department —
 * which keeps a ridge's hue honest where two territories overlap.
 */
function TerrainMesh({ territories }: { territories: DepartmentTerritory[] }) {
  const geometry = useMemo(() => {
    const geo = new THREE.PlaneGeometry(EXTENT, EXTENT, GRID - 1, GRID - 1);
    // PlaneGeometry is born in XY facing +Z. Rotating the GEOMETRY (not the
    // mesh) bakes the orientation into the vertex data, so the position
    // attribute we write below is already in world XZ and needs no further
    // transform to reason about.
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const peak = peakOf(territories);
    const scratch = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);

      // Shared sampler — the contour rings and label stems evaluate the exact
      // same surface, so nothing can drift out of alignment.
      const { height, dominant } = sampleHeight(x, z, territories, peak);

      pos.setY(i, height);

      // HUE FROM RISK ONLY. `height` is in scope on this very line and is
      // deliberately NOT passed — colorFor takes an overdue ratio and has no
      // elevation parameter to give it to.
      const color = dominant ? colorFor(dominant.overdueRatio) : scratch.set(TERRAIN.muted);
      colors[i * 3 + 0] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }, [territories]);

  // Geometry is created imperatively, so React will not dispose it on unmount.
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry}>
      {/* wireframe, not a solid surface: the lattice lets the far side of the
          terrain read through the near side, which is what makes a heightfield
          legible from a fixed camera with no orbiting. fog:true opts this
          material into the scene fog so distant grid lines fade rather than
          crowding into visual noise at the horizon. */}
      <meshBasicMaterial
        wireframe
        vertexColors
        fog
        transparent
        opacity={0.85}
      />
    </mesh>
  );
}

/**
 * Vertical stem + billboarded label at each department peak.
 *
 * Rendered as drei <Text> inside a <Billboard>, NOT as an HTML overlay: a
 * wall display has no DOM scaling guarantee, and HTML labels would neither
 * respect the scene fog nor occlude correctly against the terrain.
 */
function PeakLabels({ territories }: { territories: DepartmentTerritory[] }) {
  const peak = peakOf(territories);

  return (
    <>
      {territories.map(territory => {
        const [x, z] = territory.anchor;
        // Sampled from the real surface, NOT re-derived as
        // (openCount / peak) * MAX_HEIGHT. That formula gives this territory's
        // OWN Gaussian at its own centre, ignoring every neighbour that also
        // contributes there — so wherever two territories overlapped, the stem
        // started below the summit it was supposed to rise from.
        const { height } = sampleHeight(x, z, territories, peak);
        const color = colorFor(territory.overdueRatio);
        const hex = `#${color.getHexString()}`;
        const labelY = height + 5.5;

        return (
          <group key={territory.slug} position={[x, 0, z]}>
            {/* Stem from the peak up to the label. Starts AT the summit rather
                than at ground level so it never draws through the mesh. */}
            <line>
              <bufferGeometry
                attach="geometry"
                onUpdate={self => self.setFromPoints([
                  new THREE.Vector3(0, height, 0),
                  new THREE.Vector3(0, labelY - 1.4, 0),
                ])}
              />
              <lineBasicMaterial attach="material" color={hex} transparent opacity={0.5} />
            </line>

            <Billboard position={[0, labelY, 0]}>
              {/* Department name carries the risk hue — the same channel as the
                  terrain beneath it, so label and ground never disagree.

                  JetBrains Mono here too, not just on the count: at wall
                  distance a mixed-face pairing reads as two unrelated
                  captions, and the uppercase department name benefits from the
                  same fixed advance width the count relies on. */}
              <Text
                font={MONO_FONT}
                characters={LABEL_GLYPHS}
                fontSize={1.9}
                color={hex}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.04}
                outlineColor={TERRAIN.bg}
              >
                {territory.label.toUpperCase()}
              </Text>
              {/* Count beneath the name. Neutral grey on purpose: the NUMBER is
                  the height channel, and colouring it by risk would imply the
                  two channels are linked.

                  letterSpacing removed with the font landing — it was standing
                  in for a fixed advance width, and keeping both would now
                  double-space glyphs that already carry their own metrics.

                  The real payoff is stability, not typography: a proportional
                  face gives '1 OPEN' and '8 OPEN' different widths, so a
                  centred label visibly jitters left and right as counts change
                  on a display nobody is touching. Monospace pins it. */}
              <Text
                font={MONO_FONT}
                characters={LABEL_GLYPHS}
                position={[0, -2.1, 0]}
                fontSize={1.25}
                color={TERRAIN.muted}
                anchorX="center"
                anchorY="middle"
                outlineWidth={0.03}
                outlineColor={TERRAIN.bg}
              >
                {`${territory.openCount} OPEN`}
              </Text>
            </Billboard>
          </group>
        );
      })}
    </>
  );
}

/**
 * CAMERA RECOVERY.
 *
 * OrbitControls is present but heavily damped, and the camera returns to its
 * default three-quarter framing after 60s of no interaction. Without this the
 * wall display keeps whatever angle the last passer-by dragged it to — which
 * is the failure mode a zero-interaction view exists to avoid.
 *
 * The idle clock is driven by the controls' own 'start' event rather than
 * document-level pointer listeners: only actual camera manipulation should
 * postpone the reset, not someone walking past a touch screen.
 *
 * The return is an eased lerp inside useFrame, not a jump — a hard snap on a
 * wall display reads as a glitch.
 */
function CameraRecovery() {
  const { camera } = useThree();
  const controls = useRef<import('three-stdlib').OrbitControls | null>(null);
  const lastInteraction = useRef<number>(Date.now());
  const returning = useRef(false);

  const markInteraction = useCallback(() => {
    lastInteraction.current = Date.now();
    // Cancels an in-flight return: a passer-by grabbing the view mid-glide
    // must take control immediately rather than fight the animation.
    returning.current = false;
  }, []);

  useFrame((_, delta) => {
    const idleFor = Date.now() - lastInteraction.current;
    if (!returning.current && idleFor > IDLE_RESET_MS) returning.current = true;
    if (!returning.current) return;

    // Frame-rate independent easing. A bare `lerp(x, 0.02)` runs twice as fast
    // at 120Hz as at 60Hz; this converges in the same wall-clock time on both.
    const t = 1 - Math.pow(0.12, delta);
    camera.position.lerp(HOME_POS, t);

    if (controls.current) {
      controls.current.target.lerp(HOME_TARGET, t);
      controls.current.update();
    }

    // Settled — stop lerping so the camera is not permanently animating.
    if (camera.position.distanceTo(HOME_POS) < 0.05) {
      camera.position.copy(HOME_POS);
      controls.current?.target.copy(HOME_TARGET);
      controls.current?.update();
      returning.current = false;
      lastInteraction.current = Date.now();
    }
  });

  return (
    <OrbitControls
      ref={controls}
      // Heavily damped per the zero-interaction doctrine: the view should feel
      // weighted, not flick-scrollable.
      enableDamping
      dampingFactor={0.03}
      rotateSpeed={0.35}
      zoomSpeed={0.4}
      enablePan={false}
      // Never below the horizon — an executive overview looking up through the
      // ground plane is meaningless.
      maxPolarAngle={Math.PI / 2.15}
      minPolarAngle={Math.PI / 6}
      minDistance={30}
      maxDistance={120}
      target={HOME_TARGET.clone()}
      onStart={markInteraction}
      onChange={() => { if (!returning.current) markInteraction(); }}
    />
  );
}

export interface WorkloadTerrainProps {
  tasks: Task[];
  currentUser: User;
  error?: string | null;
  isLoading?: boolean;
}

export default function WorkloadTerrain({
  tasks,
  currentUser,
  error,
  isLoading,
}: WorkloadTerrainProps) {
  const territories = useMemo(
    () => buildTerritories(tasks, currentUser),
    [tasks, currentUser]
  );

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-2xl" style={{ background: TERRAIN.bg }}>
        <p className="text-sm text-zinc-500">Resolving workload terrain…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center rounded-2xl" style={{ background: TERRAIN.bg }}>
        <p className="text-sm font-medium text-rose-400">{error}</p>
      </div>
    );
  }

  // Distinguished from "no data": an empty terrain for a Tier 3 operator with
  // no visible tasks is CORRECT, not broken, and saying so is better than
  // rendering an unexplained void on a wall display.
  if (territories.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-2xl" style={{ background: TERRAIN.bg }}>
        <p className="text-sm font-medium text-zinc-400">No open workload in view.</p>
        <p className="text-xs text-zinc-600">Territories appear as tasks are opened.</p>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-hidden rounded-2xl" style={{ background: TERRAIN.bg }}>
      <Canvas
        camera={{ position: HOME_POS.toArray(), fov: 42, near: 0.1, far: 400 }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
      >
        <color attach="background" args={[TERRAIN.bg]} />
        {/* Fog attenuation. Near/far chosen so the terrain's far edge dissolves
            into the background instead of terminating at a hard rectangle,
            which would read as a cropped image rather than a landscape. */}
        <fog attach="fog" args={[TERRAIN.bg, 55, 165]} />

        {/* meshBasicMaterial is unlit, so no lights are needed — and adding
            them would cost frames on a display that renders continuously. */}
        <TerrainMesh territories={territories} />
        <ContourLines territories={territories} />
        <PeakLabels territories={territories} />
        <CameraRecovery />
      </Canvas>

      {/* Static legend. Not a hover HUD — it is always present, because the
          view must be fully readable with no pointer anywhere near it. */}
      <div className="pointer-events-none absolute bottom-4 left-4 flex flex-col gap-1.5 text-[10px] uppercase tracking-widest text-zinc-500">
        <span>Height · open tasks</span>
        <div className="flex items-center gap-2">
          <span>Hue · overdue</span>
          <span className="h-1.5 w-20 rounded-full" style={{ background: `linear-gradient(90deg, ${TERRAIN.blue}, ${TERRAIN.cyan} 35%, ${TERRAIN.rose})` }} />
        </div>
      </div>
    </div>
  );
}
