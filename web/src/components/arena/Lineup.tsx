"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { ContactShadows, Environment, Grid, Lightformer, Sparkles } from "@react-three/drei";
import { ACESFilmicToneMapping, AdditiveBlending, Color, DoubleSide, SRGBColorSpace } from "three";
import type { Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, PerspectiveCamera, PointLight } from "three";
import { Anchor, LabelLayer, type AnchorMap, type LabelSpec } from "./Labels";
import { Robot, type Mood } from "./Robot";

/** "contained": a fix is proposed and the gate over the culprit is shut. "writing": the gate has
 * opened for the one approved change. "fixed": Flagsmith serves it. */
export type SuspectState = "changed" | "scanning" | "cleared" | "culprit" | "contained" | "writing" | "kept" | "fixed";

export interface Suspect {
  name: string;
  color: string;
}

export interface LineupProps {
  suspects: Suspect[];
  states: SuspectState[];
  /** Where the investigator stands, as a (possibly fractional) index along the row. */
  inspectorAt: number;
  /** At rest the investigator comes to the front of the row, beside the suspect it marked. */
  inspectorFront?: boolean;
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
  /** What the culprit's tag says instead of "broke it" (e.g. "fix not served"). */
  culpritNote?: string;
  /** Lets the visitor pick a suspect to replay: the characters become clickable. */
  onPick?: (index: number) => void;
  /** Called once the scene has drawn its first frames (or after a few seconds if it cannot). */
  onReady?: () => void;
  /** CSS selector of something laid over the scene that tags must not cover (a title). */
  avoid?: string;
  motion: boolean;
}

const GAP = 2.05;
const ROW = 8.4; // the widest a row gets: more suspects stand closer together and smaller
const GOOD = "#4ade80";
const BAD = "#f87171";
const SCAN = "#5ee6ff";
const GLASS = "#cdd9f3"; // the gate's cell: clear glass, not a state colour
const REST = "#7f8bb3"; // a pad with nothing decided yet
const FIXED = "#c9ffdd"; // the fixed flag's ring: the brightest thing on the floor

/** A pad's ring carries state only: nothing decided, under the scan, cleared, culprit, fixed. */
const RING: Record<SuspectState, string> = {
  changed: REST,
  scanning: SCAN,
  cleared: GOOD,
  culprit: BAD,
  contained: BAD,
  writing: SCAN,
  kept: GOOD,
  fixed: FIXED,
};

const MOOD: Record<SuspectState, Mood> = {
  changed: "idle",
  scanning: "search",
  cleared: "idle",
  culprit: "sad",
  contained: "sad",
  writing: "idle",
  kept: "idle",
  fixed: "happy", // the one that was fixed is the one that celebrates
};

/** Where the investigator stands when it comes forward: in line with a suspect that stepped out. */
const FRONT = 1.2;

const gapOf = (n: number) => Math.min(GAP, ROW / Math.max(1, n - 1));
const xOf = (i: number, n: number) => (i - (n - 1) / 2) * gapOf(n);

/** One changed flag as a character on its pad. Cleared ones step back out of the line, the
 * culprit steps forward, and the gate (a glass cell) shuts over it alone. On approval the gate
 * lifts open for the one change, and it is gone once Flagsmith serves the fix. */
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
  const forward = state === "culprit" || state === "contained" || state === "writing" || state === "fixed";

  useFrame((_, dt) => {
    const k = motion ? Math.min(1, dt * 3.2) : 1;
    if (root.current) {
      const z = back ? -1.15 : state === "fixed" ? 1.45 : forward ? 0.95 : 0;
      root.current.position.z += (z - root.current.position.z) * k;
    }
    if (lift.current) {
      // a pickable suspect rises a little under the pointer
      const y = 0.15 + (hover && onPick ? 0.22 : 0);
      lift.current.position.y += (y - lift.current.position.y) * Math.min(1, dt * 10);
    }
    if (beam.current) {
      const o = state === "scanning" ? 0.22 : state === "fixed" ? 0.16 : 0;
      beam.current.opacity += (o - beam.current.opacity) * Math.min(1, dt * 6);
      target.set(state === "fixed" ? GOOD : SCAN);
      beam.current.color.lerp(target, k);
    }
    if (ring.current) {
      target.set(RING[state]);
      ring.current.color.lerp(target, k);
      ring.current.emissive.lerp(target, k);
    }
    if (cell.current) {
      // shut over the culprit, lifted clear while the change is written, away otherwise
      const y = state === "contained" ? 1.02 : state === "writing" ? 3.6 : 7;
      cell.current.position.y += (y - cell.current.position.y) * (motion ? Math.min(1, dt * 3.4) : 1);
      cell.current.visible = cell.current.position.y < 6.6;
    }
    if (glass.current) {
      target.set(state === "writing" ? SCAN : GLASS);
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
          <meshStandardMaterial ref={ring} color={REST} emissive={REST} emissiveIntensity={2.2} toneMapped={false} />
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
            color={GLASS}
            transmission={0.9}
            thickness={0.3}
            roughness={0.05}
            ior={1.3}
            transparent
            opacity={0.92}
            attenuationColor={GLASS}
            attenuationDistance={2.4}
          />
        </mesh>
        <Anchor id={`suspect-${index}`} anchors={anchors} position={[0, 2.5, 0]} />
        <Anchor id={`gate-${index}`} anchors={anchors} position={[0, state === "writing" ? 3.7 : 3.35, 0]} />
      </group>
    </group>
  );
}

/** The investigator: stands behind the row and moves to whoever it is replaying. */
function Inspector({ at, front, count, mood, motion, anchors }: { at: number; front: boolean; count: number; mood: Mood; motion: boolean; anchors: AnchorMap }) {
  const ref = useRef<Group>(null);
  useFrame((_, dt) => {
    if (!ref.current) return;
    const x = xOf(at, count);
    const z = front ? FRONT : -2.7;
    const k = motion ? Math.min(1, dt * 2.4) : 1;
    ref.current.position.x += (x - ref.current.position.x) * k;
    ref.current.position.z += (z - ref.current.position.z) * k;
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

/** Width the page's dock takes down the right of a wide screen (with its margins), and the
 * height of the bar at the top. */
const DOCK = 552;
const BAR = 74;
const HALF = Math.tan((15 * Math.PI) / 180);

function Rig({ focus, at, count, alarm, hud, motion }: { focus: number | null; at: number; count: number; alarm: boolean; hud: boolean; motion: boolean }) {
  const lamp = useRef<PointLight>(null);
  const look = useRef({ x: 0, y: 0.8 });
  useFrame((state, dt) => {
    const { size, clock } = state;
    const camera = state.camera as PerspectiveCamera;
    const aspect = size.width / Math.max(1, size.height);
    // wide screens hold the whole row; a tall phone screen cannot, so there the camera stays
    // close and travels along the row with the investigator
    const tall = aspect < 1.05;
    // with panels over the lower half (wide screens only), stand further back and aim lower,
    // so the whole cast sits in the upper half of the frame
    const over = hud && size.width > 900;
    // Beside a dock: the cast has the screen to the left of it. From the pads up to the
    // investigator's tag it has to fit under the top bar, and the row has to fit the width
    // that is left. Stand as far back as the tighter of the two takes, and aim at the middle.
    const bandTop = 1 - (2 * (BAR + 70)) / size.height;
    const bandBottom = 1 - (2 * (size.height - 56)) / size.height;
    const band = Math.max(0.3, bandTop - bandBottom);
    const room = Math.max(0.3, (size.width - DOCK) / size.width);
    // a short row is framed like a row of five, so robots are the same size on every page
    const row = Math.max(4, count - 1) * gapOf(Math.max(5, count)) + 3.4;
    const back = Math.min(40, Math.max(13, 5.2 / (band * HALF), row / (2 * HALF * aspect * room)));
    const aim = 1.0 - ((bandTop + bandBottom) / 2) * HALF * back;
    // slide the picture left by half the dock, so the row is centred in the space beside it
    if (over) camera.setViewOffset(size.width, size.height, DOCK / 2, 0, size.width, size.height);
    else if (camera.view) camera.clearViewOffset();
    const wide = tall ? 15.5 : over ? back : Math.max(12.5, 6.4 / (HALF * aspect));
    const t = clock.getElapsedTime();
    const fx = focus === null ? (tall ? xOf(at, count) : 0) : xOf(focus, count);
    const k = motion ? Math.min(1, dt * 1.6) : 1;
    const drift = motion ? Math.sin(t * 0.22) * 0.5 : 0;
    // on a phone a focus beat frames the suspect and the investigator together
    const tx = focus === null ? (tall ? fx : 0) : tall ? (fx + xOf(at, count)) / 2 : fx * 0.22;
    const px = focus === null ? (tall ? fx : drift) : tx;
    const pz = focus === null ? wide : wide * (tall ? 1 : 0.93);
    const py = over ? aim + 1.6 : 3.0;
    camera.position.x += (px - camera.position.x) * k;
    camera.position.y += (py - camera.position.y) * k;
    camera.position.z += (pz - camera.position.z) * k;
    look.current.x += (tx - look.current.x) * k;
    // aim low, so the row stands in the upper two thirds and the subtitle has the floor
    look.current.y += ((over ? aim : 0.8) - look.current.y) * k;
    camera.lookAt(look.current.x, look.current.y, -0.4);
    if (lamp.current) {
      const want = alarm ? 60 + (motion ? Math.sin(t * 12) * 30 : 0) : 0;
      lamp.current.intensity += (want - lamp.current.intensity) * Math.min(1, dt * 8);
    }
  });
  return <pointLight ref={lamp} position={[0, 5, 3]} color={BAD} intensity={0} distance={22} />;
}

/** Tells the page when the scene is really on screen, so nothing plays to an empty canvas. */
function Ready({ onReady }: { onReady?: () => void }) {
  const frames = useRef(0);
  const done = useRef(false);
  const fire = useRef(onReady);
  useEffect(() => {
    fire.current = onReady;
  }, [onReady]);
  useFrame(() => {
    if (done.current) return;
    frames.current += 1;
    if (frames.current > 12) {
      done.current = true;
      fire.current?.();
    }
  });
  return null;
}

/** The line-up: every changed flag is a suspect, and the investigator works along the row. */
export default function Lineup(props: LineupProps) {
  const anchors = useMemo<AnchorMap>(() => new Map(), []);
  const n = props.suspects.length;

  const crowded = n > 7;
  const isMarked = (st: SuspectState) => st === "culprit" || st === "contained" || st === "writing" || st === "fixed";
  const decided = props.states.some(isMarked);
  const labels: LabelSpec[] = props.suspects.flatMap((s, i) => {
    if (decided && !isMarked(props.states[i])) return [];
    if (crowded && (props.states[i] === "changed" || props.states[i] === "cleared" || props.states[i] === "kept")) return [];
    const state = props.states[i];
    const tone = state === "culprit" || state === "contained" ? "bad" : state === "cleared" || state === "kept" || state === "fixed" ? "good" : state === "scanning" || state === "writing" ? "scan" : "plain";
    const quiet = props.hud === true && (state === "cleared" || state === "kept");
    const note = quiet
      ? ""
      : state === "culprit" ? (props.culpritNote ?? "broke it") : state === "contained" ? (props.fixNote ?? "fix proposed") : state === "writing" ? "writing the fix" : state === "fixed" ? "fixed" : state === "kept" ? "kept" : state === "cleared" ? "cleared" : state === "scanning" ? "replaying" : "";
    return [
      {
        id: `suspect-${i}`,
        text: note ? `${s.name} · ${note}` : s.name,
        dot: tone === "bad" ? BAD : tone === "good" ? GOOD : tone === "scan" ? SCAN : s.color,
        className: `tag-cast tag-${tone}`,
      },
    ];
  });
  // the investigator's tag goes first: it keeps its place and the others move around it
  labels.unshift({
    id: "inspector",
    text: props.inspectorTag,
    dot: SCAN,
    className: `tag-cast tag-lead${props.inspectorWorking ? " tag-working" : ""}`,
  });
  // the glass cell is the gate: say so, and say whether it is shut or open
  props.states.forEach((state, i) => {
    if (state === "contained") labels.push({ id: `gate-${i}`, text: "Gate · shut until you approve", dot: GLASS, className: "tag-cast tag-gate" });
    if (state === "writing") labels.push({ id: `gate-${i}`, text: "Gate · open for this one change", dot: SCAN, className: "tag-cast tag-scan" });
  });

  return (
    <div className={`arena lineup${props.hud ? " lineup-hud" : ""}`}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [0, 3, 13], fov: 30 }}
        gl={{ antialias: true, toneMapping: ACESFilmicToneMapping, outputColorSpace: SRGBColorSpace }}
      >
        <Ready onReady={props.onReady} />
        <Rig focus={props.focus} at={props.inspectorAt} count={n} alarm={props.alarm} hud={props.hud === true} motion={props.motion} />
        <color attach="background" args={["#0a1024"]} />
        <fog attach="fog" args={["#0a1024", 22, 62]} />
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
          <Inspector at={props.inspectorAt} front={props.inspectorFront === true} count={n} mood={props.inspectorMood} motion={props.motion} anchors={anchors} />
          {props.motion && <Sparkles count={50} scale={[18, 6, 9]} position={[0, 3, -1]} size={2.2} speed={0.25} opacity={0.4} color="#cfe3ff" />}
          <ContactShadows position={[0, 0.006, 0]} opacity={0.5} scale={24} blur={2.4} far={5} />
        </group>
      </Canvas>
      <LabelLayer anchors={anchors} labels={labels} top={props.hud ? BAR : 62} right={props.hud ? DOCK : 0} avoid={props.avoid} />
    </div>
  );
}
