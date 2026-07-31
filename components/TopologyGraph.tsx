'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Text, Line } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { Task, TaskStatus } from '../lib/types';
import { OrbPoints, type OrbState } from './DynamicOrb';

// Maps each task's lifecycle status to a DynamicOrb visual state. 'solving'
// (the highest-energy state) has no task-status equivalent here — reserved
// for other, non-task callers of DynamicOrb — so only 4 of its 5 states are
// exercised by this mapping.
const STATUS_TO_ORB_STATE: Record<TaskStatus, OrbState> = {
  backlog: 'idle',
  in_progress: 'working',
  review: 'thinking',
  deployed: 'listening',
};

// Verified live from Google Fonts' CSS2 API (JetBrains Mono, weight 400) —
// drei's <Text> renders glyphs from an actual font file (troika-three-text),
// it cannot use the browser's installed font-mono like 2D CSS text can.
const MONO_FONT_URL = 'https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxjPQ.ttf';

interface TopologyGraphProps {
  /**
   * Already RBAC + filter scoped by the caller (MissionBoard's `filtered`,
   * itself downstream of selectVisibleTasks()). This component intentionally
   * imports no data selectors and holds no task state of its own — it is
   * structurally incapable of reading a broader corpus than what it's handed.
   */
  tasks: Task[];
  dark: boolean;
  onSelectTask: (task: Task) => void;
}

type Vec3 = [number, number, number];
/** task.id -> unix-seconds timestamp the node/edge should keep flashing until. */
type FlashMap = Map<string, number>;

// Department -> orb particle base color. Mirrors the hue families already
// used per-department elsewhere in the app (USERS' avatar colors: Software
// cyan, Design purple, Data emerald, Comms & PR rose, Executive Ops indigo)
// so the constellation stays visually consistent with the rest of the UI.
// 'unassigned' (normalizeTask()'s crash-proof fallback) gets a neutral grey.
const DEPARTMENT_COLOR: Record<string, string> = {
  'Software': '#22d3ee',
  'Design': '#c084fc',
  'Data': '#34d399',
  'Comms & PR': '#fb7185',
  'Executive Ops': '#818cf8',
};
const DEFAULT_DEPARTMENT_COLOR = '#a1a1aa';

// Orb visual size: parent tasks render at 100% of this; sub-tasks at 50%,
// so they read as "moons" against their parent's "planet". Purely a visual
// scale distinction now — positioning below no longer keys off parent/
// sub-task hierarchy at all, only department.
const BASE_ORB_RADIUS = 0.34;
const SUB_TASK_ORB_SCALE = 0.5;

// Strict status -> Z-depth mapping. Depth along the pipeline is dictated
// exclusively by lifecycle status now — not department, not task/sub-task
// relationship. Camera sits further along +Z (see the Canvas below), so
// larger z = closer to camera ("Deployed"), more negative z = deeper into
// the fog ("Backlog").
const STATUS_Z: Record<TaskStatus, number> = {
  backlog: -30,
  in_progress: -15,
  review: 0,
  deployed: 15,
};

// Bounding box each status's tasks scatter within on X/Y, to prevent
// overlap without imposing any positional meaning on X/Y themselves —
// only Z carries pipeline semantics here.
const SCATTER_X_RANGE = 15; // -> X in [-15, 15]
const SCATTER_Y_RANGE = 10; // -> Y in [-10, 10]

/**
 * "Timeline Flow" layout: every task's Z coordinate is its status's fixed
 * pipeline depth — a strict, one-dimensional timeline, not a ring or an
 * orbital hierarchy. X/Y are a bounded random scatter purely to prevent
 * tasks sharing a status from overlapping; they carry no positional
 * meaning of their own. Randomized (not a deterministic hash of task id)
 * per the same literal "scatter" instruction as the prior department-rings
 * sprint's Y-stagger — re-running this layout (e.g. after the `tasks`
 * array reference changes) reshuffles X/Y rather than preserving it.
 */
function useNodeLayout(tasks: Task[]): Map<string, Vec3> {
  return useMemo(() => {
    const positions = new Map<string, Vec3>();

    tasks.forEach(task => {
      const z = STATUS_Z[task.status];
      const x = Math.random() * (SCATTER_X_RANGE * 2) - SCATTER_X_RANGE;
      const y = Math.random() * (SCATTER_Y_RANGE * 2) - SCATTER_Y_RANGE;
      positions.set(task.id, [x, y, z]);
    });

    return positions;
  }, [tasks]);
}

/**
 * Stellar node: a DynamicOrb particle sphere (state driven by the task's
 * own status, particle color driven by department) instead of a solid
 * bloom-lit mesh. The task-id label next to it is a strict neutral
 * brutalist telemetry tag, deliberately undyed by either status or
 * department.
 *
 * <points> geometry is a poor raycast target for reliable click/hover (the
 * hit threshold against a sparse point cloud is finicky), so an invisible
 * mesh sized to the same radius still carries onClick/onPointerOver/Out —
 * the orb itself is purely visual. boostRef combines hover + a recent
 * status-change flash into a single transient intensity value that
 * DynamicOrb's own useFrame reads each frame; two independent useFrame
 * loops (this one and OrbPoints') communicating via a plain ref, the same
 * pattern StarStreak below already uses for flashUntilRef.
 * useFrame lives here, inside a component actually rendered as a <Canvas>
 * child — not in the outer TopologyGraph component itself.
 */
function Star({
  task, position, flashUntilRef, onSelectTask,
}: {
  task: Task; position: Vec3; flashUntilRef: React.MutableRefObject<FlashMap>; onSelectTask: (task: Task, position: Vec3) => void;
}) {
  const boostRef = useRef(0);
  const hoverBoost = useRef(0);
  const orbState = STATUS_TO_ORB_STATE[task.status];
  const orbColor = DEPARTMENT_COLOR[task.department] ?? DEFAULT_DEPARTMENT_COLOR;
  // Sub-tasks (moons) render at half the scale of parent tasks (planets) —
  // same real parentTaskId relationship useNodeLayout() keys its orbits off.
  const isSubTask = !!task.parentTaskId;
  const orbRadius = isSubTask ? BASE_ORB_RADIUS * SUB_TASK_ORB_SCALE : BASE_ORB_RADIUS;

  useFrame(() => {
    const now = performance.now() / 1000;
    const flashUntil = flashUntilRef.current.get(task.id) ?? 0;
    const flashRemaining = Math.max(0, flashUntil - now);
    const flashBoost = flashRemaining > 0 ? flashRemaining / 1.2 : 0;
    boostRef.current = flashBoost + hoverBoost.current;
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    onSelectTask(task, position);
  };

  return (
    <group position={position}>
      <mesh
        onClick={handleClick}
        onPointerOver={() => { document.body.style.cursor = 'pointer'; hoverBoost.current = 0.4; }}
        onPointerOut={() => { document.body.style.cursor = 'auto'; hoverBoost.current = 0; }}
      >
        <sphereGeometry args={[0.42 * (orbRadius / BASE_ORB_RADIUS), 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <OrbPoints state={orbState} baseColor={orbColor} radius={orbRadius} pointCount={isSubTask ? 500 : 600} boostRef={boostRef} />
      {/* Brutalist telemetry label — strict neutral tone, never a
          status/department color. Clinical UI overlay, not a glowing
          indicator. Offset scales down with the orb so it stays
          proportionate on smaller sub-task "moons". */}
      <Text
        position={[0, 0.7 * (orbRadius / BASE_ORB_RADIUS), 0]}
        fontSize={0.26}
        color="#e5e5e5"
        font={MONO_FONT_URL}
        anchorX="center"
        anchorY="bottom"
        material-toneMapped={false}
      >
        {task.id}
      </Text>
    </group>
  );
}

const STREAK_PARTICLE_COUNT = 6;

/**
 * Bloom-reactive connection: a dim base line marks a parent/sub-task
 * relationship, with a cascade of HDR-boosted points streaking along it —
 * bright enough to catch the same Bloom pass as the stars themselves.
 * Also a <Canvas> child — useFrame here is valid for the same reason.
 */
function StarStreak({
  edgeKey, from, to, color, flashUntilRef,
}: {
  edgeKey: string; from: Vec3; to: Vec3; color: string; flashUntilRef: React.MutableRefObject<FlashMap>;
}) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.PointsMaterial>(null);
  const phases = useMemo(
    () => Array.from({ length: STREAK_PARTICLE_COUNT }, (_, i) => i / STREAK_PARTICLE_COUNT),
    []
  );
  const positionsArray = useMemo(() => new Float32Array(STREAK_PARTICLE_COUNT * 3), []);
  const baseColor = useMemo(() => new THREE.Color(color), [color]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    const now = performance.now() / 1000;
    const flashUntil = flashUntilRef.current.get(edgeKey) ?? 0;
    const surging = now < flashUntil;
    const speed = surging ? 0.9 : 0.25;

    phases.forEach((phase, i) => {
      const progress = (t * speed + phase) % 1;
      positionsArray[i * 3] = THREE.MathUtils.lerp(from[0], to[0], progress);
      positionsArray[i * 3 + 1] = THREE.MathUtils.lerp(from[1], to[1], progress);
      positionsArray[i * 3 + 2] = THREE.MathUtils.lerp(from[2], to[2], progress);
    });
    const attr = pointsRef.current?.geometry.attributes.position as THREE.BufferAttribute | undefined;
    if (attr) attr.needsUpdate = true;
    if (materialRef.current) {
      materialRef.current.size = surging ? 0.2 : 0.12;
      materialRef.current.color.copy(baseColor).multiplyScalar(surging ? 3 : 1.6);
    }
  });

  return (
    <>
      <Line points={[from, to]} color={color} lineWidth={1} transparent opacity={0.18} />
      <points ref={pointsRef}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[positionsArray, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={materialRef}
          color={color}
          size={0.12}
          transparent
          opacity={0.95}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          sizeAttenuation
          toneMapped={false}
        />
      </points>
    </>
  );
}

/**
 * Camera flight rig: lives inside <Canvas> (needs the live `camera`
 * instance from useFrame). While `focusRef.current` is set, the camera
 * lerps toward an orbit position offset from that target and the
 * OrbitControls target lerps to the target itself, producing a smooth
 * glide into orbit around whichever star was last clicked, rather than an
 * instant snap-cut. This component is rendered as a direct child of
 * <Canvas> below — never called from the outer TopologyGraph component.
 *
 * Navigation-trap fix: focusRef.current previously never cleared itself,
 * so this useFrame loop fought the user's own OrbitControls input forever
 * — every frame it kept re-lerping camera.position AND the orbit target
 * back toward the clicked star, even long after the glide had visually
 * settled, permanently damping manual zoom/pan. It now releases the lock
 * itself once the camera arrives (distance-to-target below a small
 * epsilon), handing full manual control back automatically. Clicking empty
 * canvas space (onPointerMissed, below) also clears it immediately, so a
 * user is never stuck waiting out an animation to regain control.
 */
function CameraRig({ focusRef }: { focusRef: React.MutableRefObject<Vec3 | null> }) {
  // drei's <OrbitControls> ref instance is three-stdlib's OrbitControls —
  // confirmed directly against drei's own OrbitControls.d.ts, which imports
  // and forwards that exact type as its ref generic.
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const desiredCamPos = useMemo(() => new THREE.Vector3(), []);
  const desiredTarget = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    const focus = focusRef.current;
    if (!focus) return;

    desiredTarget.set(focus[0], focus[1], focus[2]);
    desiredCamPos.set(focus[0] + 2.2, focus[1] + 1.3, focus[2] + 3.2);

    camera.position.lerp(desiredCamPos, 0.045);
    if (controlsRef.current) {
      controlsRef.current.target.lerp(desiredTarget, 0.06);
      controlsRef.current.update();
    }

    if (camera.position.distanceTo(desiredCamPos) < 0.05) {
      focusRef.current = null;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      // Default orbit target is the pipeline's own depth midpoint
      // (halfway between Backlog's z=-30 and Deployed's z=15), not the
      // world origin — CameraRig's focus-lock logic above still overrides
      // this target on click, this only governs the initial unfocused view.
      target={[0, 0, -7.5]}
      // minDistance is deliberately well below the click-to-focus fly-to
      // distance (~4.1 units, from the fixed [2.2, 1.3, 3.2] offset in
      // handleSelect below) — OrbitControls clamps spherical.radius to
      // this range on every update() call, including the ones CameraRig
      // fires every frame during an active focus-lock, so a minDistance at
      // or above that fly-to distance would fight the zoom-in itself.
      minDistance={2}
      maxDistance={120}
    />
  );
}

export default function TopologyGraph({ tasks, onSelectTask }: TopologyGraphProps) {
  const positions = useNodeLayout(tasks);
  const focusRef = useRef<Vec3 | null>(null);

  // Wall-clock (not R3F-clock) timestamps a node/edge should flash until —
  // set from a plain useEffect diff below, read back inside useFrame loops.
  const flashUntilRef = useRef<FlashMap>(new Map());
  const prevStatusRef = useRef<Map<string, TaskStatus>>(new Map());

  // Real, data-driven flash on an actual status change — not purely
  // cosmetic ambient motion. useEffect (not useFrame) is fine here: this
  // runs in TopologyGraph itself, outside the R3F tree, which is exactly
  // where a plain React effect belongs.
  useEffect(() => {
    const now = performance.now() / 1000;
    tasks.forEach(task => {
      const prevStatus = prevStatusRef.current.get(task.id);
      if (prevStatus !== undefined && prevStatus !== task.status) {
        flashUntilRef.current.set(task.id, now + 1.2);
      }
      prevStatusRef.current.set(task.id, task.status);
    });
  }, [tasks]);

  // Edges follow the only relational data the Task model actually has —
  // parentTaskId (sub-task -> parent). No synthetic "dependency" graph is
  // invented for data the app doesn't model.
  const edges = useMemo(() => {
    const segments: { key: string; from: Vec3; to: Vec3; color: string }[] = [];
    tasks.forEach(task => {
      if (!task.parentTaskId) return;
      const from = positions.get(task.id);
      const to = positions.get(task.parentTaskId);
      if (from && to) segments.push({ key: task.id, from, to, color: '#818cf8' });
    });
    return segments;
  }, [tasks, positions]);

  // Camera glides toward the clicked star; TaskPanel opens immediately in
  // the same call — both happen concurrently, neither blocks the other.
  const handleSelect = (task: Task, position: Vec3) => {
    focusRef.current = position;
    onSelectTask(task);
  };

  return (
    // TopologyGraph previously returned <Canvas> as its own root with no
    // wrapper — the directive assumed one already existed. This outer div
    // is `relative` so the absolutely-positioned gradient layer below
    // resolves against IT, not whatever positioned ancestor happens to sit
    // further up the tree (MissionBoard's own wrapper around this
    // component has no `position` set, and that file is out of scope here).
    <div className="relative w-full h-full">
      <div className="absolute inset-0 w-full h-full bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-slate-900 via-[#050505] to-black" />
      {/* gl alpha:true — required for the transparent scene (background
          <color> removed below) to actually clear to transparent instead of
          an opaque default, so the CSS gradient above shows through. */}
      <Canvas
        className="absolute inset-0"
        // Positioned along +Z, beyond Deployed's z=15, so the closest
        // pipeline stage sits comfortably in front of the camera rather
        // than behind/inside it. Elevated (y=6) for a 3/4 pipeline-flow
        // view rather than a flat head-on one. fov widened from 50 to 65
        // to frame the +/-15 X-scatter at Deployed's relatively close
        // distance (15 units) without needing to zoom out immediately.
        camera={{ position: [0, 6, 34], fov: 65 }}
        gl={{ alpha: true }}
        // Clicking empty space (no object hit) immediately releases any
        // active camera-focus lock, so a user never has to wait out the
        // fly-to animation to regain manual zoom/pan control.
        onPointerMissed={() => { focusRef.current = null; }}
      >
      {/* Environmental fog for the timeline pipeline. <Canvas> itself has
          no `fog` prop — declaring it as a scene child (attach="fog") is
          the idiomatic R3F way to set scene.fog. Fog distance is FROM THE
          CAMERA (at z=34), not raw world Z, so status Z depths translate
          to: Deployed z=15 -> 19 units away (below near=22, fully clear/
          sharp), Review z=0 -> 34 away (~30% fogged, mid-ground), In
          Progress z=-15 -> 49 away (~68% fogged — heavy envelopment
          beginning, per the directive), Backlog z=-30 -> 64 away (at/
          beyond far=62, essentially fully obscured — "deep in the fog"). */}
      <fog attach="fog" args={['#050505', 22, 62]} />
      {/* No starfield, no ambient dust particles — the background stays a
          totally empty void so the CSS radial gradient + fog behind the
          Canvas do all the spatial-depth work, per the brutalist doctrine
          that this scene contain nothing but the primary task orbs and
          their real parent/sub-task edge connections (StarStreak below —
          functional graph data, not decorative clutter). */}
      <ambientLight intensity={0.08} />

      {edges.map(seg => (
        <StarStreak key={seg.key} edgeKey={seg.key} from={seg.from} to={seg.to} color={seg.color} flashUntilRef={flashUntilRef} />
      ))}
      {tasks.map(task => {
        const position = positions.get(task.id);
        if (!position) return null;
        return (
          <Star
            key={task.id}
            task={task}
            position={position}
            flashUntilRef={flashUntilRef}
            onSelectTask={handleSelect}
          />
        );
      })}

      <CameraRig focusRef={focusRef} />

      <EffectComposer>
        <Bloom luminanceThreshold={0.15} luminanceSmoothing={0.9} intensity={1.4} mipmapBlur />
      </EffectComposer>
      </Canvas>
    </div>
  );
}
