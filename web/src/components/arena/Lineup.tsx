"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Lightformer, Sparkles } from "@react-three/drei";
import { ACESFilmicToneMapping, AdditiveBlending, Color, DoubleSide, SRGBColorSpace } from "three";
import type { Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PointLight } from "three";
import { Anchor, LabelLayer, type AnchorMap, type LabelSpec } from "./Labels";
import { Robot, type Mood } from "./Robot";

export type SuspectState = "changed" | "scanning" | "cleared" | "culprit" | "contained" | "kept" | "fixed";

export interface Suspect {
  name: string;
  color: string;
}

export interface LineupProps {
  suspects: Suspect[];
  states: SuspectState[];
  /** Where the investigator stands, as a (possibly fractional) index along the row. */
  inspectorAt: number;
  inspectorMood: Mood;
  inspectorTag: string;
  /** The investigator is the one doing something right now: its tag shows it. */
  inspectorWorking: boolean;
  /** The agent just broke: the room flashes red. */
  alarm: boolean;
  /** Index the camera closes in on, or null for the whole row. */
  focus: number | null;
  /** The page floats a panel over the lower part: frame the row in the upper half instead. */
  hud?: boolean;
  /** What the culprit's tag says once a fix is proposed, e.g. "fix: tier0_production only". */
  fixNote?: string;
  /** Lets the visitor pick a suspect to replay: the characters become clickable. */
  onPick?: (index: number) => void;
  motion: boolean;
}

const GAP = 2.05;
const ROW = 8.4; // the widest a row gets: more suspects stand closer together and smaller
const GOOD = "#4ade80";
const BAD = "#f87171";
const SCAN = "#5ee6ff";

const RING: Record<SuspectState, string | null> = {
  changed: null, // the suspect's own colour
  scanning: SCAN,
  cleared: GOOD,
  culprit: BAD,
  contained: BAD,
  kept: GOOD,
  fixed: GOOD,
};

const MOOD: Record<SuspectState, Mood> = {
  changed: "idle",
  scanning: "search",
  cleared: "idle",
  culprit: "sad",
  contained: "sad",
  kept: "happy",
  fixed: "idle",
};

const gapOf = (n: number) => Math.min(GAP, ROW / Math.max(1, n - 1));
const xOf = (i: number, n: number) => (i - (n - 1) / 2) * gapOf(n);

/** One changed flag as a character on its pad. Cleared ones step back out of the line, the
 * culprit steps forward, and a glass cell comes down over it alone. */
function SuspectFigure({
  suspect,
  state,
  index,
  count,
  motion,
  anchors,
  onPick,
}: {
  suspect: Suspect;
  state: SuspectState;
  index: number;
  count: number;
  motion: boolean;
  anchors: AnchorMap;
  onPick?: () => void;
}) {
  const lift = useRef<Group>(null);
  const [hover, setHover] = useState(false);
  const root = useRef<Group>(null);
  const beam = useRef<MeshBasicMaterial>(null);
  const ring = useRef<MeshStandardMaterial>(null);
  const cell = useRef<Mesh>(null);
  const glass = useRef<MeshPhysicalMaterial>(null);
  const target = useMemo(() => new Color(), []);

  const size = gapOf(count) / GAP;
  const back = state === "cleared" || state === "kept";
  const forward = state === "culprit" || state === "contained" || state === "fixed";
  const caged = state === "contained" || state === "fixed";

  useFrame((_, dt) => {
    const k = motion ? Math.min(1, dt * 3.2) : 1;
    if (root.current) {
      const z = back ? -1.15 : forward ? 0.95 : 0;
      root.current.position.z += (z - root.current.position.z) * k;
    }
    if (lift.current) {
      // a pickable suspect rises a little under the pointer
      const y = 0.15 + (hover && onPick ? 0.22 : 0);
      lift.current.position.y += (y - lift.current.position.y) * Math.min(1, dt * 10);
    }
    if (beam.current) {
      const o = state === "scanning" ? 0.22 : 0;
      beam.current.opacity += (o - beam.current.opacity) * Math.min(1, dt * 6);
    }
    if (ring.current) {
      target.set(RING[state] ?? suspect.color);
      ring.current.color.lerp(target, k);
      ring.current.emissive.lerp(target, k);
    }
    if (cell.current) {
      const y = caged ? 1.02 : 6.5;
      cell.current.position.y += (y - cell.current.position.y) * (motion ? Math.min(1, dt * 4) : 1);
      cell.current.visible = cell.current.position.y < 6.2;
    }
    if (glass.current) {
      target.set(state === "fixed" ? GOOD : BAD);
      glass.current.color.lerp(target, k);
      glass.current.attenuationColor.lerp(target, k);
    }
  });

  return (
    <group
      position={[xOf(index, count), 0, 0]}
      scale={size}
      onPointerOver={
        onPick &&
        ((e) => {
          e.stopPropagation();
          setHover(true);
          document.body.style.cursor = "pointer";
        })
      }
      onPointerOut={
        onPick &&
        (() => {
          setHover(false);
          document.body.style.cursor = "";
        })
      }
      onClick={
        onPick &&
        ((e) => {
          e.stopPropagation();
          onPick();
        })
      }
    >
      <group ref={root}>
        <mesh position={[0, 0.07, 0]} receiveShadow castShadow>
          <cylinderGeometry args={[0.78, 0.86, 0.14, 48]} />
          <meshPhysicalMaterial color="#232a45" roughness={0.4} metalness={0.3} clearcoat={0.6} />
        </mesh>
        <mesh position={[0, 0.145, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.62, 0.74, 64]} />
          <meshStandardMaterial ref={ring} color={suspect.color} emissive={suspect.color} emissiveIntensity={2.2} toneMapped={false} />
        </mesh>
        <group ref={lift} position={[0, 0.15, 0]}>
          <Robot team={suspect.color} mood={MOOD[state]} scale={1.08} motion={motion} seed={index * 3 + 1} gaze />
        </group>
        {/* the scan: a soft column of light over whoever is being replayed */}
        <mesh position={[0, 2.6, 0]}>
          <cylinderGeometry args={[0.25, 0.95, 5, 40, 1, true]} />
          <meshBasicMaterial ref={beam} color={SCAN} transparent opacity={0} side={DoubleSide} depthWrite={false} blending={AdditiveBlending} />
        </mesh>
        {/* the fix reaches this one flag only */}
        <mesh ref={cell} position={[0, 6.5, 0]} visible={false}>
          <capsuleGeometry args={[0.82, 1.15, 8, 40]} />
          <meshPhysicalMaterial
            ref={glass}
            color={BAD}
            transmission={0.9}
            thickness={0.3}
            roughness={0.05}
            ior={1.3}
            transparent
            opacity={0.92}
            attenuationColor={BAD}
            attenuationDistance={2.4}
          />
        </mesh>
        <Anchor id={`suspect-${index}`} anchors={anchors} position={[0, 2.5, 0]} />
      </group>
    </group>
  );
}

/** The investigator: stands behind the row and moves to whoever it is replaying. */
function Inspector({ at, count, mood, motion, anchors }: { at: number; count: number; mood: Mood; motion: boolean; anchors: AnchorMap }) {
  const ref = useRef<Group>(null);
  useFrame((_, dt) => {
    if (!ref.current) return;
    const x = xOf(at, count);
    ref.current.position.x += (x - ref.current.position.x) * (motion ? Math.min(1, dt * 2.4) : 1);
  });
  return (
    <group ref={ref} position={[xOf(at, count), 0, -2.7]}>
      <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.95, 1.1, 1.0, 48]} />
        <meshPhysicalMaterial color="#1b2140" roughness={0.4} metalness={0.3} clearcoat={0.6} />
      </mesh>
      <mesh position={[0, 1.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.78, 0.9, 64]} />
        <meshStandardMaterial color={SCAN} emissive={SCAN} emissiveIntensity={2} toneMapped={false} />
      </mesh>
      <group position={[0, 1.0, 0]}>
        <Robot team="#5ee6ff" mood={mood} scale={1.5} motion={motion} shield seed={11} gaze />
      </group>
      <Anchor id="inspector" anchors={anchors} position={[0, 4.35, 0]} />
    </group>
  );
}

function Rig({ focus, at, count, alarm, hud, motion }: { focus: number | null; at: number; count: number; alarm: boolean; hud: boolean; motion: boolean }) {
  const lamp = useRef<PointLight>(null);
  const look = useRef({ x: 0, y: 0.8 });
  useFrame(({ camera, size, clock }, dt) => {
    const aspect = size.width / Math.max(1, size.height);
    // wide screens hold the whole row; a tall phone screen cannot, so there the camera stays
    // close and travels along the row with the investigator
    const tall = aspect < 1.05;
    // with panels over the lower half (wide screens only), stand further back and aim lower,
    // so the whole cast sits in the upper half of the frame
    const over = hud && size.width > 900;
    const wide = tall ? 15.5 : Math.max(over ? 17.5 : 12.5, 6.4 / (Math.tan((15 * Math.PI) / 180) * aspect));
    const t = clock.getElapsedTime();
    const fx = focus === null ? (tall ? xOf(at, count) : 0) : xOf(focus, count);
    const k = motion ? Math.min(1, dt * 1.6) : 1;
    const drift = motion ? Math.sin(t * 0.22) * 0.5 : 0;
    const px = focus === null ? (tall ? fx : drift) : fx * 0.72;
    const pz = focus === null ? wide : wide * 0.66;
    const py = over ? 3.5 : focus === null ? 3.0 : 2.5;
    camera.position.x += (px - camera.position.x) * k;
    camera.position.y += (py - camera.position.y) * k;
    camera.position.z += (pz - camera.position.z) * k;
    look.current.x += ((focus === null ? (tall ? fx : 0) : fx * 0.8) - look.current.x) * k;
    // aim low, so the row stands in the upper two thirds and the subtitle has the floor
    look.current.y += ((over ? -1.75 : focus === null ? 0.8 : 1.05) - look.current.y) * k;
    camera.lookAt(look.current.x, look.current.y, -0.4);
    if (lamp.current) {
      const want = alarm ? 60 + (motion ? Math.sin(t * 12) * 30 : 0) : 0;
      lamp.current.intensity += (want - lamp.current.intensity) * Math.min(1, dt * 8);
    }
  });
  return <pointLight ref={lamp} position={[0, 5, 3]} color={BAD} intensity={0} distance={22} />;
}

/** The line-up: every changed flag is a suspect, and the investigator works along the row. */
export default function Lineup(props: LineupProps) {
  const anchors = useMemo<AnchorMap>(() => new Map(), []);
  const n = props.suspects.length;

  const crowded = n > 7;
  const labels: LabelSpec[] = props.suspects.flatMap((s, i) => {
    if (crowded && (props.states[i] === "changed" || props.states[i] === "cleared" || props.states[i] === "kept")) return [];
    const state = props.states[i];
    const tone = state === "culprit" || state === "contained" ? "bad" : state === "cleared" || state === "kept" || state === "fixed" ? "good" : state === "scanning" ? "scan" : "plain";
    const quiet = props.hud === true && (state === "cleared" || state === "kept");
    const note = quiet
      ? ""
      : state === "culprit" ? "broke it" : state === "contained" ? (props.fixNote ?? "fix proposed") : state === "fixed" ? "fixed" : state === "kept" ? "kept" : state === "cleared" ? "cleared" : state === "scanning" ? "replaying" : "";
    return [
      {
        id: `suspect-${i}`,
        text: note ? `${s.name} · ${note}` : s.name,
        dot: tone === "bad" ? BAD : tone === "good" ? GOOD : tone === "scan" ? SCAN : s.color,
        className: `tag-cast tag-${tone}`,
      },
    ];
  });
  labels.push({
    id: "inspector",
    text: props.inspectorTag,
    dot: SCAN,
    className: `tag-cast tag-lead${props.inspectorWorking ? " tag-working" : ""}`,
  });

  return (
    <div className={`arena lineup${props.hud ? " lineup-hud" : ""}`}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 3, 13], fov: 30 }}
        gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      >
        <Rig focus={props.focus} at={props.inspectorAt} count={n} alarm={props.alarm} hud={props.hud === true} motion={props.motion} />
        <color attach="background" args={["#0a1024"]} />
        <fog attach="fog" args={["#0a1024", 15, 40]} />
        <ambientLight intensity={0.6} />
        <hemisphereLight args={["#cfe3ff", "#070b18", 0.75]} />
        <directionalLight position={[5, 9, 7]} intensity={2.3} castShadow shadow-mapSize={[1024, 1024]} shadow-camera-left={-9} shadow-camera-right={9} shadow-camera-top={9} shadow-camera-bottom={-9} />
        <directionalLight position={[-6, 5, -8]} intensity={1.8} color="#5ee6ff" />
        <directionalLight position={[7, 3, -6]} intensity={1.2} color="#ff8a4c" />
        <Environment resolution={256}>
          <Lightformer intensity={2} position={[0, 5, -6]} scale={[12, 4, 1]} color="#d6e8ff" />
          <Lightformer intensity={1.5} position={[-6, 3, 2]} scale={[4, 6, 1]} color="#ffd0a8" />
          <Lightformer intensity={1.3} position={[6, 2, 3]} scale={[4, 4, 1]} color="#8ff3ff" />
        </Environment>

        <group position={[0, -1.15, 0]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[44, 64]} />
            <meshStandardMaterial color="#10162e" roughness={0.9} />
          </mesh>
          <Grid position={[0, 0.004, 0]} infiniteGrid cellSize={0.7} cellThickness={0.6} cellColor="#27305a" sectionSize={3.5} sectionThickness={1} sectionColor="#3b4680" fadeDistance={32} fadeStrength={1.6} />
          {props.suspects.map((s, i) => (
            <SuspectFigure key={s.name} suspect={s} state={props.states[i]} index={i} count={n} motion={props.motion} anchors={anchors} onPick={props.onPick ? () => props.onPick?.(i) : undefined} />
          ))}
          <Inspector at={props.inspectorAt} count={n} mood={props.inspectorMood} motion={props.motion} anchors={anchors} />
          {props.motion && <Sparkles count={50} scale={[18, 6, 9]} position={[0, 3, -1]} size={2.2} speed={0.25} opacity={0.4} color="#cfe3ff" />}
          <ContactShadows position={[0, 0.006, 0]} opacity={0.5} scale={24} blur={2.4} far={5} />
        </group>
      </Canvas>
      <LabelLayer anchors={anchors} labels={labels} />
    </div>
  );
}
