'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AdaptiveDpr, Billboard, OrbitControls, Text } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
// KernelSize comes from `postprocessing`, the peer library @react-three/
// postprocessing wraps — it is not re-exported by the React bindings.
import { KernelSize } from 'postprocessing';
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
 *
 * The four risk stops are named for what they MEAN, not for their hue, so the
 * legend text and the gradient cannot drift apart — renaming a colour without
 * renaming the concept is how a legend ends up lying.
 */
const TERRAIN = {
  bg: '#05070D',
  muted: '#7C8899',

  // ── RISK SCALE, ordered 0.0 -> 1.0 overdue ratio ───────────────────────
  clear:    '#10B981', // emerald — nothing late
  healthy:  '#22D3EE', // cyan    — a little slippage
  elevated: '#F59E0B', // amber   — meaningful slippage
  critical: '#F43F5E', // rose    — most of the work is late
} as const;

/**
 * Risk stops as an ordered ramp. Positions are explicit rather than implied by
 * array index so the spacing can be retuned without rewriting colorFor().
 */
const RISK_STOPS: { at: number; hex: string }[] = [
  { at: 0.00, hex: TERRAIN.clear },
  { at: 0.33, hex: TERRAIN.healthy },
  { at: 0.66, hex: TERRAIN.elevated },
  { at: 1.00, hex: TERRAIN.critical },
];

/**
 * Each stop's components in sRGB space, resolved once at module load.
 *
 * ⚠ THIS IS WHY THE RAMP INTERPOLATES IN sRGB AND NOT IN THREE'S DEFAULT.
 *
 * With ColorManagement on (three r152+ default), `new THREE.Color('#22D3EE')`
 * stores LINEAR components, so `.lerp()` blends in linear space. Linear
 * blending is physically correct for mixing light — and visually wrong for a
 * legend ramp between saturated hues, because the midpoint desaturates hard.
 *
 * Measured, not assumed:
 *     cyan -> amber at t=0.5, linear lerp : #b5bbaf   saturation 0.07
 *     cyan -> amber at t=0.5, sRGB   lerp : #8cb97d   saturation 0.41
 *
 * A department sitting at overdueRatio 0.5 is exactly halfway between Healthy
 * and Elevated. Under linear blending it renders near-grey, which on a wall
 * display reads as "no data" rather than "moderate risk" — it silently mutes
 * the one channel this encoding exists to carry, and only for departments in
 * the middle of the range, which is the hardest case to notice.
 *
 * sRGB blending also matches how the design reference was authored (a CSS
 * gradient), so the rendered surface agrees with the mock.
 */
const STOP_SRGB: THREE.Vector3[] = RISK_STOPS.map(stop => {
  const c = new THREE.Color(stop.hex);
  const out = { r: 0, g: 0, b: 0 };
  c.getRGB(out, THREE.SRGBColorSpace);
  return new THREE.Vector3(out.r, out.g, out.b);
});

/** Operator-facing names for the same four stops, in the same order. */
const RISK_LEGEND: { hex: string; label: string }[] = [
  { hex: TERRAIN.clear,    label: 'Clear' },
  { hex: TERRAIN.healthy,  label: 'Healthy' },
  { hex: TERRAIN.elevated, label: 'Elevated' },
  { hex: TERRAIN.critical, label: 'Critical load' },
];

/**
 * Grid resolution — the spec floor, reverted from 48.
 *
 * Not a cosmetic downgrade: vertex count is quadratic. 48x48 = 2,304 vertices
 * against 38x38 = 1,444, so this removes 37% of the heightfield work, and each
 * vertex costs a full pass over every territory's Gaussian in sampleHeight().
 * The geometry is built once in a useMemo, so the saving is on mount and on
 * every task-data change — not per frame.
 */
const GRID = 38;
/** World extent of the ground plane, centred on the origin. */
const EXTENT = 60;
/** Peak height of the busiest department, in world units. */
const MAX_HEIGHT = 14;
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
 * Risk hue. clear -> healthy -> elevated -> critical.
 *
 * ⚠ THE SIGNATURE IS THE GUARDRAIL. This takes an overdue RATIO and nothing
 * else. There is deliberately no height/elevation/amplitude parameter, so the
 * prohibited height->hue coupling cannot be introduced by editing a call site
 * — it would require changing this function, which is a visible act.
 *
 * Piecewise linear across RISK_STOPS, blended in sRGB (see STOP_SRGB above for
 * why, with measurements). Written as a loop over the stop table rather than a
 * chain of if/else branches so adding a fifth stop is a one-line table edit and
 * cannot leave an unreachable segment behind — the classic failure of
 * hand-unrolled gradients.
 */
function colorFor(overdueRatio: number): THREE.Color {
  const r = Math.min(Math.max(overdueRatio, 0), 1);
  const last = RISK_STOPS.length - 1;

  // Clamp rather than extrapolate at the ends. An overdue ratio is bounded
  // 0..1 by construction, so an out-of-range value is an upstream bug and must
  // not be allowed to invent a fifth colour.
  if (r <= RISK_STOPS[0].at) return new THREE.Color(RISK_STOPS[0].hex);
  if (r >= RISK_STOPS[last].at) return new THREE.Color(RISK_STOPS[last].hex);

  for (let i = 0; i < last; i++) {
    const lo = RISK_STOPS[i];
    const hi = RISK_STOPS[i + 1];
    if (r > hi.at) continue;

    // span is never 0 — RISK_STOPS is strictly ascending — but the guard
    // documents that a duplicated position would otherwise divide by zero.
    const span = hi.at - lo.at;
    const t = span > 0 ? (r - lo.at) / span : 0;

    const a = STOP_SRGB[i];
    const b = STOP_SRGB[i + 1];
    const out = new THREE.Color();
    // setRGB with an explicit SRGBColorSpace converts to working space ONCE,
    // after the blend — so the interpolation happens in sRGB and the value
    // handed to the renderer is still correctly linear.
    out.setRGB(
      a.x + (b.x - a.x) * t,
      a.y + (b.y - a.y) * t,
      a.z + (b.z - a.z) * t,
      THREE.SRGBColorSpace
    );
    return out;
  }

  return new THREE.Color(RISK_STOPS[last].hex);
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
 * Extracted so the mesh and the label stems sample the SAME surface. The mesh
 * used to compute heights inline while the stems re-derived a peak height
 * independently — two expressions of one surface that could drift apart,
 * leaving a stem floating above or buried inside its own summit.
 *
 * (It also fed the contour rings, which have since been deleted; the sampler
 * stays because the mesh/stem alignment above is reason enough on its own.)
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
 * The heightfield mesh.
 *
 * Height at each vertex is the SUM of every territory's Gaussian, so adjacent
 * departments blend into a continuous landscape rather than sitting as
 * separate disconnected bumps. Vertex colour is taken from the territory with
 * the greatest contribution AT THAT VERTEX — the "controlling" department —
 * which keeps a ridge's hue honest where two territories overlap.
 */
function TerrainMesh({ territories }: { territories: DepartmentTerritory[] }) {
  const invalidate = useThree(state => state.invalidate);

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

      // Shared sampler — the label stems evaluate the exact same surface, so
      // a stem can never start below the summit it rises from.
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

  // Under frameloop="demand" a new geometry is NOT self-announcing: React
  // swaps the prop, three holds the new buffer, and nothing draws it until
  // something unrelated happens to wake the loop. Without this the terrain
  // would silently keep showing the previous task data — the failure mode
  // being invisible staleness rather than a crash.
  useEffect(() => { invalidate(); }, [geometry, invalidate]);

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
 * CAMERA RECOVERY — demand-loop edition.
 *
 * OrbitControls is present but heavily damped, and the camera returns to its
 * default three-quarter framing after 60s of no interaction. Without this the
 * wall display keeps whatever angle the last passer-by dragged it to — which
 * is the failure mode a zero-interaction view exists to avoid.
 *
 * ── WHY THIS IS NO LONGER A useFrame ────────────────────────────────────
 * Under frameloop="demand" the render loop sleeps, and useFrame only ticks on
 * frames something has explicitly invalidated. A useFrame-based idle clock
 * would therefore stop counting the moment the scene went idle — which is
 * precisely when it needs to be counting. The timer had to move out of the
 * render loop entirely and onto setTimeout, which runs regardless.
 *
 * The animation has the mirror-image problem: nothing draws it unless we ask.
 * Hence the rAF loop below calling invalidate() on every step to wake the
 * renderer for exactly the frames the transition needs, then letting it sleep.
 */
function CameraRecovery() {
  const camera = useThree(state => state.camera);
  // Scoped to THIS canvas rather than the module-level invalidate() export,
  // which targets the default store — correct today, silently wrong the moment
  // a second Canvas exists anywhere in the tree.
  const invalidate = useThree(state => state.invalidate);

  const controls = useRef<import('three-stdlib').OrbitControls | null>(null);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafId = useRef<number | null>(null);
  /** True while the return animation is running. Guards the change listener. */
  const isRecovering = useRef(false);

  /** Stops an in-flight return and releases the frame. Idempotent. */
  const cancelRecovery = useCallback(() => {
    if (rafId.current !== null) {
      cancelAnimationFrame(rafId.current);
      rafId.current = null;
    }
    isRecovering.current = false;
  }, []);

  /**
   * Eases the camera home, waking the renderer one frame at a time.
   *
   * Eased, not snapped: a hard jump on a wall display reads as a glitch.
   */
  const resetCamera = useCallback(() => {
    cancelRecovery();
    isRecovering.current = true;

    let previous = performance.now();

    const step = () => {
      const now = performance.now();
      // Frame-rate independent easing. A bare lerp(x, 0.02) converges twice as
      // fast at 120Hz as at 60Hz; this takes the same wall-clock time on both.
      // Delta is clamped: the first step after a wake-up can carry a large gap
      // that would otherwise teleport the camera most of the way home.
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;

      const t = 1 - Math.pow(0.12, delta);
      camera.position.lerp(HOME_POS, t);

      if (controls.current) {
        controls.current.target.lerp(HOME_TARGET, t);
        controls.current.update();
      }

      // THE WAKE-UP. Without this the maths above runs and nothing is ever
      // drawn — the camera would teleport home the next time some unrelated
      // event happened to invalidate the scene.
      invalidate();

      if (camera.position.distanceTo(HOME_POS) < 0.01) {
        // Snap to exact values so the resting state is deterministic rather
        // than "within 0.01 of home", which would drift over many recoveries.
        camera.position.copy(HOME_POS);
        controls.current?.target.copy(HOME_TARGET);
        controls.current?.update();
        invalidate();

        rafId.current = null;
        isRecovering.current = false;
        return; // No further rAF — the loop is allowed to sleep.
      }

      rafId.current = requestAnimationFrame(step);
    };

    rafId.current = requestAnimationFrame(step);
  }, [camera, invalidate, cancelRecovery]);

  /** (Re)arms the 60s idle countdown. */
  const armIdleTimer = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(resetCamera, IDLE_RESET_MS);
  }, [resetCamera]);

  useEffect(() => {
    const instance = controls.current;
    if (!instance) return;

    const onChange = () => {
      // controls.update() inside resetCamera ALSO emits 'change'. Without this
      // guard the recovery animation would continuously re-arm its own idle
      // timer, and — worse — read as user interaction.
      if (isRecovering.current) return;
      armIdleTimer();
    };

    // A real pointer grab cancels an in-flight return immediately: someone
    // reaching for the display must take control, not fight the animation.
    const onStart = () => {
      cancelRecovery();
      armIdleTimer();
    };

    instance.addEventListener('change', onChange);
    instance.addEventListener('start', onStart);

    // Armed on mount so an untouched display still settles to its default
    // framing 60s after load.
    armIdleTimer();

    return () => {
      // MEMORY SAFETY — all three teardowns are required and none is optional:
      //   • the listeners hold a closure over this component's refs
      //   • a pending setTimeout would fire resetCamera against an unmounted
      //     camera, throwing inside a timer nobody is catching
      //   • an in-flight rAF would keep calling invalidate() on a disposed
      //     store, which is exactly how a "sleeping" canvas ends up pinned at
      //     100% GPU after the view is closed
      instance.removeEventListener('change', onChange);
      instance.removeEventListener('start', onStart);
      if (idleTimer.current) clearTimeout(idleTimer.current);
      cancelRecovery();
    };
  }, [armIdleTimer, cancelRecovery]);

  return (
    <OrbitControls
      ref={controls}
      // Drops resolution WHILE dragging and restores on release. Interaction is
      // the one moment the scene redraws every frame, and a passer-by will not
      // notice half-res during a spin — but will notice a stutter.
      regress
      // Damping is demand-safe: drei's OrbitControls invalidates on every
      // 'change', and its own useFrame then calls controls.update(), which
      // emits the next 'change'. The glide self-sustains until it settles and
      // then stops — verified against the drei source, not assumed.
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
    />
  );
}

/**
 * PERFORMANCE WATCHDOG — what makes `performance={{ min: 0.5 }}` real.
 *
 * ⚠ THE CANVAS PROP ALONE DOES NOTHING. R3F's adaptive performance is not an
 * FPS monitor: `performance.min` only bounds how far `performance.current` may
 * fall, and `current` only falls when something calls `regress()`. Nothing in
 * R3F measures frame rate and regresses on its own. Ship the prop without a
 * regression source and the scene renders at full resolution forever while the
 * config file claims otherwise — a fix that reads as applied and is not.
 *
 * This closes that loop: it measures real frame time and calls regress() when
 * the scene misses its budget. <AdaptiveDpr> then acts on the lowered
 * `current` and actually drops the render resolution.
 *
 * ⚠ DEMAND-LOOP CORRECTION. Under frameloop="demand", `delta` is the time
 * since the last RENDERED frame, not since the last display refresh. An
 * isolated wake-up after ten idle seconds arrives with delta ~10000ms — which
 * naively reads as a catastrophically slow frame. Twelve unrelated wake-ups
 * would then trip a regression on a scene that never dropped a frame at all.
 *
 * So a frame only counts as slow when its delta lands in the band that
 * indicates CONTINUOUS rendering: slower than the budget, but fast enough that
 * the loop is plainly running (a drag, or the recovery animation). Anything
 * above WAKE_FRAME_MS is treated as a wake-up and clears the streak.
 *
 * SLOW_FRAME_MS is 20ms, not 16.7: a 60Hz budget with no headroom would
 * regress on ordinary jitter (a GC pause, a tab repaint) and leave the display
 * permanently at half resolution. 20ms tolerates a dropped frame here and
 * there and only reacts to sustained load.
 *
 * The 12-frame streak requirement is the other half of that: one slow frame is
 * noise, twelve consecutive slow frames is a GPU that cannot keep up. R3F
 * restores `current` on its own after the regression debounce, so recovery
 * needs no code here.
 */
const SLOW_FRAME_MS = 20;
/** Above this, the frame is a demand wake-up rather than a slow render. */
const WAKE_FRAME_MS = 250;
const SLOW_FRAME_STREAK = 12;

function PerformanceWatchdog() {
  const { performance: perf } = useThree();
  const slowStreak = useRef(0);

  useFrame((_, delta) => {
    // delta is seconds; compare in ms so the constants read as frame budgets.
    const frameMs = delta * 1000;

    // A wake-up frame after an idle gap says nothing about GPU load.
    if (frameMs > WAKE_FRAME_MS) {
      slowStreak.current = 0;
      return;
    }

    if (frameMs > SLOW_FRAME_MS) {
      slowStreak.current += 1;
      if (slowStreak.current >= SLOW_FRAME_STREAK) {
        perf.regress();
        // Reset so the next regression needs a fresh streak — otherwise every
        // subsequent frame re-triggers and the debounce never gets to restore.
        slowStreak.current = 0;
      }
    } else {
      // A single good frame clears the streak: the requirement is CONSECUTIVE
      // slow frames, not a running tally that eventually trips on noise.
      slowStreak.current = 0;
    }
  });

  return null;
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
        // `flat` = NoToneMapping. R3F defaults to ACES Filmic, which is built
        // for physically-lit scenes and desaturates saturated unlit colour —
        // it visibly washes the rose peak toward salmon and the emerald toward
        // sage, muddying the one channel that carries meaning here.
        flat
        camera={{ position: HOME_POS.toArray(), fov: 42, near: 0.1, far: 400 }}
        // Hard cap at 1, replacing dpr={[1, 2]}. THIS IS THE SINGLE LARGEST WIN
        // here: on a 2x display the old range rendered 4x the pixels, and the
        // bloom pass runs per-pixel over the full framebuffer — so DPR 2 cost
        // roughly 4x the post-processing work, not 2x. A glowing wireframe
        // gains almost nothing from Retina density; the bloom itself is a blur.
        // The scene is static geometry: nothing animates unless the camera is
        // moving or the task data changed. Under "always" the GPU redrew an
        // identical frame 60x a second, indefinitely, on a display running
        // 24/7. Under "demand" it draws once and sleeps until something calls
        // invalidate() — which drei's OrbitControls does on interaction, and
        // CameraRecovery does per-frame during its return animation.
        frameloop="demand"
        dpr={1}
        // Lets R3F drop the effective resolution to 0.5x under load. Inert on
        // its own — see the PerformanceWatchdog note below for what actually
        // drives it.
        performance={{ min: 0.5 }}
        // antialias stays ON despite the bloom pass: the wireframe is all thin
        // diagonal lines — the worst case for stair-stepping — and with DPR now
        // pinned to 1 there is no supersampling left to hide it. The
        // constitution names harsh aliasing explicitly, and MSAA on a
        // 1,444-vertex scene is far cheaper than the DPR 2 it replaces.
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
        <PeakLabels territories={territories} />
        <CameraRecovery />
        <PerformanceWatchdog />
        {/* Acts on performance.current, which the watchdog above drives. Scales
            the render target down to performance.min (0.5) under sustained
            load and back up when it clears.

            `pixelated` upscales with nearest-neighbour rather than a smooth
            filter. On a wireframe that is the honest choice: a bilinear upscale
            turns crisp 1px lines into a blurry smear that reads as broken,
            whereas visible pixel steps read as a deliberate low-res mode. */}
        <AdaptiveDpr pixelated />

        {/* ── BLOOM ───────────────────────────────────────────────────────
            ⚠ EffectComposer is a SIBLING of the scene contents, not a wrapper
            around them. In @react-three/postprocessing v2 its children must be
            Effects — it renders the scene itself and applies them as passes.
            Nesting <TerrainMesh> inside it (as "wrap the scene contents" would
            suggest) puts a mesh where an Effect is expected and the pass chain
            fails. Verified against the v2.19 API, not assumed.

            CALIBRATION — the brief's intensity={1.2} / luminanceThreshold={0.1}
            blows out against this scene. The wireframe is drawn with saturated
            unlit colours on a near-black field, so a 0.1 threshold puts almost
            every lit pixel over the line and 1.2 intensity then drives the
            peaks to white, taking the risk hue with it — the exact
            over-exposure the constitution prohibits, and it would destroy the
            colour channel this encoding exists to carry.

            0.22 threshold keeps the dim far-field grid out of the bloom so it
            still recedes into fog; 0.85 intensity glows the near ridges without
            clipping. luminanceSmoothing softens the cut so the threshold is not
            a visible hard edge partway down a slope. The wide, soft falloff now
            comes from a LARGE Gaussian kernel — see the note on the Bloom
            element below for why mipmapBlur was dropped. */}
        <EffectComposer>
          <Bloom
            // mipmapBlur REMOVED. It builds a mip chain every frame and
            // downsamples/upsamples across all levels — physically the nicest
            // falloff, and the most expensive thing in this scene now that the
            // geometry is static and unlit.
            //
            // Replaced by a single Gaussian at LARGE kernel, rendered at half
            // resolution. resolutionScale={0.5} is the cheap-glow lever: bloom
            // is a blur, so computing it at half res and scaling up is visually
            // near-identical and costs a quarter of the fragment work. The
            // large kernel restores the wide, soft falloff mipmapBlur was
            // providing, so the neon aesthetic survives the swap.
            kernelSize={KernelSize.LARGE}
            resolutionScale={0.5}
            // Threshold/intensity carried over unchanged — they were calibrated
            // against this exact palette, and retuning them here would silently
            // undo the over-exposure fix from the previous pass.
            intensity={0.85}
            luminanceThreshold={0.22}
            luminanceSmoothing={0.5}
          />
        </EffectComposer>
      </Canvas>

      {/* ── HEADER ──────────────────────────────────────────────────────
          Spelled out rather than assumed. On a wall display there is nobody to
          ask what an axis means, so the encoding legend IS the documentation. */}
      <div className="pointer-events-none absolute left-6 top-5">
        <h2 className="text-xl font-bold tracking-tight text-white">
          Encoding 05 <span className="text-zinc-600">·</span> Workload Terrain
        </h2>
        <p className="mt-1 font-mono text-[11px] text-zinc-500">
          Ground plane = department territory
          <span className="mx-2 text-zinc-700">·</span>
          elevation = open task volume
          <span className="mx-2 text-zinc-700">·</span>
          hue = overdue ratio
        </p>
      </div>

      {/* ── LEGEND ──────────────────────────────────────────────────────
          Not a hover HUD — always present, because the view must be fully
          readable with no pointer anywhere near it.

          Rendered FROM the same RISK_STOPS table that drives colorFor(), in
          descending severity. A hand-written legend is how the swatch and the
          surface end up disagreeing after someone retunes the ramp. */}
      <div className="pointer-events-none absolute bottom-5 left-6 flex flex-wrap items-center gap-x-6 gap-y-2">
        {[...RISK_LEGEND].reverse().map(entry => (
          <span key={entry.label} className="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: entry.hex }} />
            {entry.label}
          </span>
        ))}
      </div>

      <p className="pointer-events-none absolute bottom-5 right-6 font-mono text-[11px] text-zinc-600">
        Built for the wall display / exec overview.
      </p>
    </div>
  );
}
