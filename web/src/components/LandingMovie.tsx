"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useReducedMotion } from "@/lib/hooks";
import type { Mood } from "./arena/Robot";
import type { Suspect, SuspectState } from "./arena/Lineup";
import { Icon } from "./Icon";

const Lineup = dynamic(() => import("./arena/Lineup"), {
  ssr: false,
  loading: () => <div className="arena arena-loading" aria-hidden />,
});

/**
 * The first screen is a short film, not a page to read. Five changed flags stand in a line-up;
 * the investigator replays them, the innocent step back, the culprit steps forward and is
 * contained on its own, and one button is left for a person to press. The flags and the order
 * of the replays are the recorded run bench/exports/opspilot-eval-1.json.
 */
const CAST: Suspect[] = [
  { name: "context", color: "#f472b6" },
  { name: "max steps", color: "#fbbf24" },
  { name: "model", color: "#a3e635" },
  { name: "prompt", color: "#ff8a4c" },
  { name: "tools", color: "#38bdf8" },
];

interface Beat {
  line: string;
  ms: number;
  states: SuspectState[];
  at: number;
  mood: Mood;
  tag: string;
  working: boolean;
  alarm?: boolean;
  focus?: number;
  left: number;
  /** What the big number counts on this beat (suspects unless said otherwise). */
  unit?: string;
}

const all = (s: SuspectState): SuspectState[] => CAST.map(() => s);
const set = (base: SuspectState, changes: Record<number, SuspectState>): SuspectState[] => CAST.map((_, i) => changes[i] ?? base);

const BEATS: Beat[] = [
  { line: "Five flags changed.", ms: 2400, states: all("changed"), at: 2, mood: "idle", tag: "TrustGate · standing by", working: false, left: 5 },
  { line: "The agent broke.", ms: 2000, states: all("changed"), at: 2, mood: "alert", tag: "TrustGate · alerted", working: true, alarm: true, left: 5 },
  { line: "Which one did it?", ms: 2400, states: set("changed", { 3: "scanning", 4: "scanning" }), at: 3.5, mood: "search", tag: "TrustGate · replaying", working: true, left: 5 },
  { line: "Three cleared.", ms: 1900, states: set("cleared", { 3: "changed", 4: "changed" }), at: 3.5, mood: "search", tag: "TrustGate · replaying", working: true, left: 2 },
  { line: "One more replay.", ms: 2200, states: set("cleared", { 3: "scanning", 4: "changed" }), at: 3, mood: "search", tag: "TrustGate · replaying", working: true, left: 2 },
  { line: "Found it.", ms: 2400, states: set("cleared", { 3: "culprit" }), at: 3, mood: "alert", tag: "TrustGate · found it", working: true, focus: 3, left: 1 },
  { line: "Fix only that one.", ms: 2600, states: set("cleared", { 3: "contained" }), at: 3, mood: "idle", tag: "TrustGate · proposing", working: true, focus: 3, left: 1 },
  { line: "Your call.", ms: 6500, states: set("cleared", { 3: "contained" }), at: 3, mood: "idle", tag: "TrustGate · waiting for you", working: false, left: 1 },
  { line: "Fixed. The rest stay.", ms: 4600, states: set("kept", { 3: "fixed" }), at: 1.5, mood: "happy", tag: "Flagsmith · serving the fix", working: true, left: 4, unit: "kept" },
];
const ASK = 7;
const DONE = BEATS.length - 1;

export function LandingMovie({ watchHref, incidents }: { watchHref: string | null; incidents: number | null }) {
  const reduced = useReducedMotion();
  const [beat, setBeat] = useState(0);
  const [paused, setPaused] = useState(false);
  // under reduced motion the film rests on its ending; the dots still step through it
  const [stepped, setStepped] = useState(false);
  const at = reduced && !stepped ? DONE : beat;
  const b = BEATS[at];

  useEffect(() => {
    if (paused || reduced) return;
    const timer = setTimeout(() => setBeat((n) => (n >= DONE ? 0 : n + 1)), BEATS[beat].ms);
    return () => clearTimeout(timer);
  }, [beat, paused, reduced]);

  const go = (n: number) => {
    setStepped(true);
    setBeat(n);
  };

  return (
    <section className={`movie${b.alarm ? " movie-alarm" : ""}`} aria-label="How TrustGate works">
      <Lineup
        suspects={CAST}
        states={b.states}
        inspectorAt={b.at}
        inspectorMood={b.mood}
        inspectorTag={b.tag}
        inspectorWorking={b.working}
        alarm={b.alarm === true}
        focus={b.focus ?? null}
        fixNote="fix: tier 0 only"
        motion={!reduced}
      />

      <div className="movie-count" aria-hidden>
        <b key={b.left}>{b.left}</b>
        <span>{b.unit ?? (b.left === 1 ? "suspect" : "suspects")}</span>
      </div>

      <div className="movie-foot">
        {/* the key restarts the entrance, so each line arrives like a subtitle */}
        <h1 key={at} className="movie-line">
          {b.line}
        </h1>

        <div className="movie-actions">
          {at === ASK ? (
            <button type="button" className="movie-approve" onClick={() => go(DONE)}>
              <Icon name="check" size={18} />
              Approve
              {!reduced && !paused && <i aria-hidden />}
            </button>
          ) : (
            watchHref && (
              <Link href={watchHref} className="btn btn-primary">
                <Icon name="play" size={13} />
                Open a real one
              </Link>
            )
          )}
          <a href="#incidents" className="btn">
            Incidents{incidents !== null ? ` · ${incidents}` : ""}
          </a>
        </div>

        <div className="movie-track">
          {!reduced && (
            <button type="button" className="movie-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play" : "Pause"}>
              <Icon name={paused ? "play" : "pause"} size={11} />
            </button>
          )}
          {BEATS.map((x, i) => (
            <button
              key={i}
              type="button"
              className={i === at ? "on" : i < at ? "past" : undefined}
              onClick={() => go(i)}
              aria-label={`Scene ${i + 1}: ${x.line}`}
              aria-current={i === at ? "step" : undefined}
            />
          ))}
          <span className="movie-source">Recorded run opspilot-eval-1, dramatised</span>
        </div>
      </div>
    </section>
  );
}
