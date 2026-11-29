"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { castColor } from "@/lib/cast";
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
const CAST: Suspect[] = ["agent_context_mode", "agent_max_steps", "agent_model", "agent_prompt_version", "agent_tool_policy"].map((name, i) => ({ name, color: castColor(i) }));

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
  { line: "Found it.", ms: 2400, states: set("cleared", { 3: "culprit" }), at: 2, mood: "alert", tag: "TrustGate · found it", working: true, focus: 3, left: 1 },
  { line: "Fix only that one.", ms: 2600, states: set("cleared", { 3: "contained" }), at: 2, mood: "idle", tag: "TrustGate · proposing", working: true, focus: 3, left: 1 },
  { line: "Your call.", ms: 6500, states: set("cleared", { 3: "contained" }), at: 2, mood: "idle", tag: "TrustGate · waiting for you", working: false, focus: 3, left: 1 },
  { line: "The gate opens.", ms: 1900, states: set("cleared", { 3: "writing" }), at: 2, mood: "idle", tag: "Gate · writing the change", working: true, focus: 3, left: 1 },
  { line: "Fixed. The rest stay.", ms: 4600, states: set("kept", { 3: "fixed" }), at: 2, mood: "happy", tag: "Flagsmith · serving the fix", working: true, focus: 3, left: 4, unit: "kept" },
];
const ASK = 7;
const DONE = BEATS.length - 1;

const CULPRIT = 3;
/** The recorded run found it in three search replays (bench/exports/opspilot-eval-1.json). */
const RECORDED_SEARCH_REPLAYS = 3;

interface Game {
  cleared: number[];
  scanning: number | null;
  found: boolean;
  approved: boolean;
}
const NEW_GAME: Game = { cleared: [], scanning: null, found: false, approved: false };

/** The same scene, played by the visitor: every pick replays one suspect on its own. */
function gameBeat(g: Game): Beat {
  const tries = g.cleared.length + (g.found ? 1 : 0);
  const states = CAST.map((_, i): SuspectState => {
    if (g.scanning === i) return "scanning";
    if (i === CULPRIT && g.found) return g.approved ? "fixed" : "contained";
    if (g.approved) return "kept";
    return g.cleared.includes(i) ? "cleared" : "changed";
  });
  const base = { ms: 0, states, left: tries, unit: tries === 1 ? "guess" : "guesses" };
  if (g.approved) return { ...base, line: "Fixed. The rest stay.", at: CULPRIT - 1, mood: "happy", tag: "Flagsmith · serving the fix", working: true, focus: CULPRIT };
  if (g.found) return { ...base, line: `Found it in ${tries}.`, at: CULPRIT - 1, mood: "alert", tag: "TrustGate · waiting for you", working: false, focus: CULPRIT };
  if (g.scanning !== null) return { ...base, line: "Checking…", at: g.scanning, mood: "search", tag: "TrustGate · checking the record", working: true };
  if (tries === 0) return { ...base, line: "Your turn. Pick one.", at: 2, mood: "idle", tag: "TrustGate · your move", working: false };
  return { ...base, line: "Not that one.", at: g.cleared[g.cleared.length - 1], mood: "idle", tag: "TrustGate · your move", working: false };
}

export function LandingMovie({ watchHref, incidents }: { watchHref: string | null; incidents: number | null }) {
  const reduced = useReducedMotion();
  const [beat, setBeat] = useState(0);
  const [paused, setPaused] = useState(false);
  // under reduced motion the film rests on its ending; the dots still step through it
  const [stepped, setStepped] = useState(false);
  // null while the film plays; a game once the visitor picks a suspect
  const [game, setGame] = useState<Game | null>(null);
  const at = reduced && !stepped ? DONE : beat;
  const b = game ? gameBeat(game) : BEATS[at];

  useEffect(() => {
    if (paused || reduced || game) return;
    const timer = setTimeout(() => setBeat((n) => (n >= DONE ? 0 : n + 1)), BEATS[beat].ms);
    return () => clearTimeout(timer);
  }, [beat, paused, reduced, game]);

  // a pick is one replay: the light stays on the suspect for a moment, then the verdict lands
  const scanning = game?.scanning ?? null;
  useEffect(() => {
    if (scanning === null) return;
    const timer = setTimeout(() => {
      setGame((g) => {
        if (!g || g.scanning === null) return g;
        return g.scanning === CULPRIT ? { ...g, scanning: null, found: true } : { ...g, scanning: null, cleared: [...g.cleared, g.scanning] };
      });
    }, 1200);
    return () => clearTimeout(timer);
  }, [scanning]);

  const go = (n: number) => {
    setStepped(true);
    setGame(null);
    setBeat(n);
  };

  const pick = (i: number) => {
    setGame((g) => {
      const now = g ?? NEW_GAME;
      if (now.scanning !== null || now.found || now.cleared.includes(i)) return now;
      return { ...now, scanning: i };
    });
  };

  const asking = game ? game.found && !game.approved : at === ASK;

  return (
    <section className={`movie${b.alarm ? " movie-alarm" : ""}${game ? " movie-game" : ""}`} aria-label="How TrustGate works">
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
        avoid=".movie-head"
        onPick={pick}
        motion={!reduced}
      />

      <div className="movie-head">
        <p>For teams running AI agents behind Flagsmith feature flags</p>
        <h1>Find the flag that broke your AI agent. Fix only that one.</h1>
      </div>

      <div className="movie-count" aria-hidden>
        <b key={`${game ? "g" : "f"}${b.left}`}>{b.left}</b>
        <span>{b.unit ?? (b.left === 1 ? "suspect" : "suspects")}</span>
      </div>

      <div className="movie-foot">
        {/* the key restarts the entrance, so each line arrives like a subtitle */}
        <p key={b.line} className="movie-line" aria-live="polite">
          {b.line}
        </p>

        <div className="movie-actions">
          <button
            type="button"
            className={`movie-approve${asking ? "" : " is-off"}`}
            disabled={!asking}
            aria-hidden={!asking}
            tabIndex={asking ? 0 : -1}
            onClick={() => (game ? setGame({ ...game, approved: true }) : go(ASK + 1))}
          >
            <Icon name="check" size={18} />
            Approve
            {asking && !game && !reduced && !paused && <i aria-hidden />}
          </button>
          {game ? (
            <button type="button" className="btn btn-primary" onClick={() => setGame(NEW_GAME)}>
              <Icon name="undo" size={14} />
              Again
            </button>
          ) : (
            <button type="button" className="btn btn-primary movie-play" onClick={() => setGame(NEW_GAME)}>
              Find it yourself
            </button>
          )}
          {game ? (
            <button type="button" className="btn" onClick={() => go(0)}>
              <Icon name="play" size={12} />
              Watch it solve
            </button>
          ) : (
            watchHref && (
              <Link href={watchHref} className="btn">
                Open a real one
              </Link>
            )
          )}
        </div>

        <div className="movie-track">
          {game ? (
            <span className="movie-hint">
              {game.approved
                ? `In the recorded run TrustGate needed ${RECORDED_SEARCH_REPLAYS} search replays: it tests groups, not one flag at a time`
                : game.found
                  ? "One flag, one segment. Nothing changes until you approve"
                  : "Guess which flag broke it. A scripted replay of the recorded run"}
            </span>
          ) : (
            <>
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
            </>
          )}
          <span className="movie-source">
            {incidents !== null && (
              <a href="#incidents">
                {incidents} incidents ↓
              </a>
            )}
            <span className="movie-credit">Recorded run opspilot-eval-1, dramatised</span>
          </span>
        </div>
      </div>
    </section>
  );
}
