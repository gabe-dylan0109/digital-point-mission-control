'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Text, Line, Stars } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';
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

// Status -> label text color mapping (unrelated to the orb's own particle
// color below, which is now data-driven by department instead of status).
const STATUS_COLOR: Record<TaskStatus, string> = {
  in_progress: '#22d3ee',
  review: '#c026d3',
  deployed: '#ffd700',
  backlog: '#93c5fd',
};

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

/**
 * Deterministic, non-physics layout: cluster tasks by department around a
 * ring, then spread each department's tasks in a small circle within its
 * cluster. No force-simulation library is introduced.
 */
function useNodeLayout(tasks: Task[]): Map<string, Vec3> {
  return useMemo(() => {
    const positions = new Map<string, Vec3>();
    const departments = Array.from(new Set(tasks.map(t => t.department)));
    const deptRadius = 4;
    const clusterRadius = 1.2;
    const deptAngleStep = (Math.PI * 2) / Math.max(departments.length, 1);

    departments.forEach((dept, deptIndex) => {
      const deptTasks = tasks.filter(t => t.department === dept);
      const deptAngle = deptIndex * deptAngleStep;
      const cx = Math.cos(deptAngle) * deptRadius;
      const cz = Math.sin(deptAngle) * deptRadius;
      const angleStep = (Math.PI * 2) / Math.max(deptTasks.length, 1);

      deptTasks.forEach((task, i) => {
        const a = i * angleStep;
        const x = cx + Math.cos(a) * clusterRadius;
        const z = cz + Math.sin(a) * clusterRadius;
        const y = ((i % 3) - 1) * 0.6;
        positions.set(task.id, [x, y, z]);
      });
    });

    return positions;
  }, [tasks]);
}

/**
 * Stellar node: now a DynamicOrb particle sphere (state driven by the
 * task's own status) instead of a solid bloom-lit mesh. The old status
 * color mapping (STATUS_COLOR) is superseded by DynamicOrb's own
 * monochrome/teal state palette, so it's no longer passed in here.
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
  const labelColor = STATUS_COLOR[task.status];
  const orbColor = DEPARTMENT_COLOR[task.department] ?? DEFAULT_DEPARTMENT_COLOR;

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
        <sphereGeometry args={[0.42, 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      <OrbPoints state={orbState} baseColor={orbColor} radius={0.34} pointCount={600} boostRef={boostRef} />
      <Text
        position={[0, 0.7, 0]}
        fontSize={0.34}
        color={labelColor}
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
 */
function CameraRig({ focusRef }: { focusRef: React.MutableRefObject<Vec3 | null> }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const controlsRef = useRef<any>(null);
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
  });

  return <OrbitControls ref={controlsRef} makeDefault />;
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
      <Canvas className="absolute inset-0" camera={{ position: [0, 3, 9], fov: 50 }} gl={{ alpha: true }}>
      {/* Environmental fog for holographic depth. <Canvas> itself has no
          `fog` prop — declaring it as a scene child (attach="fog") is the
          idiomatic R3F way to set scene.fog. Tuned to this scene's actual
          scale (department ring radius 4, cluster radius 1.2, camera ~9-10
          units out) rather than the far larger 10-50 range that fits a
          bigger scene: near=8 keeps close nodes fully clear, far=32 fades
          the furthest ones toward the gradient background without
          erasing them. */}
      <fog attach="fog" args={['#050505', 8, 32]} />
      {/* Subtle procedural starfield for atmospheric depth — drei's built-in
          Stars, not a hand-rolled shader, to stay dependency-free. */}
      <Stars radius={80} depth={40} count={2500} factor={3} saturation={0} fade speed={0.4} />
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
