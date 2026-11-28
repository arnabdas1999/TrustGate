"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "@/lib/hooks";
import { Icon } from "./Icon";

/**
 * The product in twenty seconds, with nothing to read first: a release flips five flags, the
 * agent breaks, sandbox replays rule flags out until one is left, a one-segment fix is proposed,
 * a person approves it, and Flagsmith serves it. The flags, values and replays are the recorded
 * run bench/exports/opspilot-eval-1.json, played back; nothing here is live.
 */

const FLAGS = [
  { name: "context_mode", old: "summary", next: "full_history" },
  { name: "max_steps", old: "6", next: "12" },
  { name: "model", old: "flagship", next: "cheap" },
  { name: "prompt_version", old: "v1_strict", next: "v2_fast" },
  { name: "tool_policy", old: "restricted", next: "expanded" },
];
const CULPRIT = 3;

/** The recorded replays: which changes each one applied, and how many runs failed. */
const REPLAYS: { label: string; on: number[]; tally: string; outcome: "fail" | "pass" | "open" }[] = [
  { label: "All five", on: [0, 1, 2, 3, 4], tally: "3/3", outcome: "fail" },
  { label: "None", on: [], tally: "0/3", outcome: "pass" },
  { label: "Half", on: [0, 1, 2], tally: "0/3", outcome: "open" },
  { label: "Other half", on: [3, 4], tally: "1/1", outcome: "fail" },
  { label: "One", on: [3], tally: "1/1", outcome: "fail" },
  { label: "Confirm", on: [3], tally: "3/3", outcome: "fail" },
];

const ACTS = [
  { title: "A release flips five flags", start: 0 },
  { title: "Replays rule flags out", start: 7 },
  { title: "The smallest fix, for you to approve", start: 13 },
  { title: "Flagsmith serves it", start: 16 },
];
const LAST = 18;
/** How long each beat holds, in ms: quick flips, slower replays, a pause on the ending. */
const hold = (beat: number) => (beat < 6 ? 420 : beat === 6 ? 1100 : beat < 13 ? 900 : beat === 13 ? 1300 : beat < 16 ? 800 : beat < LAST ? 1500 : 2600);

/** Every failing replay has to contain the cause, so it cuts the suspects to what it applied. */
function suspectsAfter(rows: number): Set<number> {
  let left = new Set(FLAGS.map((_, i) => i));
  for (const r of REPLAYS.slice(0, rows)) {
    if (r.outcome !== "fail") continue;
    left = new Set([...left].filter((i) => r.on.includes(i)));
  }
  return left;
}

export function HeroFilm() {
  const reduced = useReducedMotion();
  const [beat, setBeat] = useState(0);
  const [paused, setPaused] = useState(false);
  // under reduced motion the film rests on its last frame; the act buttons still step through it
  const [stepped, setStepped] = useState(false);
  const still = reduced && !stepped;
  const b = still ? LAST : beat;

  useEffect(() => {
    if (paused || reduced) return;
    const timer = setTimeout(() => setBeat((n) => (n >= LAST ? 0 : n + 1)), hold(beat));
    return () => clearTimeout(timer);
  }, [beat, paused, reduced]);

  const rows = Math.max(0, Math.min(REPLAYS.length, b - 6));
  const left = suspectsAfter(rows);
  const broken = b >= 6 && b < 16;
  const found = b >= 12;
  const proposed = b >= 13;
  const aiming = b >= 14;
  const pressed = b >= 15;
  const verified = b >= 16;
  const act = b >= 16 ? 3 : b >= 13 ? 2 : b >= 7 ? 1 : 0;

  const counts: number[] = [FLAGS.length];
  for (let i = 1; i <= rows; i++) {
    const n = suspectsAfter(i).size;
    if (n !== counts[counts.length - 1]) counts.push(n);
  }

  const jump = (start: number) => {
    setStepped(true);
    setBeat(start);
  };

  return (
    <figure className="film" aria-label="How TrustGate works, shown on a recorded run">
      <header className="film-bar">
        <span className="film-agent">
          <span className={`film-lamp${broken ? " bad" : ""}`} aria-hidden />
          OpsPilot <i>payments-prod</i>
        </span>
        <span className={`film-health${broken ? " bad" : verified ? " good" : ""}`}>
          {broken ? "Failing 3 of 3 runs" : verified ? "Healthy again" : "Healthy"}
        </span>
        {!reduced && (
          <button type="button" className="film-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the walkthrough" : "Pause the walkthrough"}>
            <Icon name={paused ? "play" : "pause"} size={12} />
          </button>
        )}
      </header>

      <div className="film-flags">
        {FLAGS.map((f, i) => {
          const flipped = b >= i + 1;
          const state = !flipped
            ? "old"
            : verified
              ? i === CULPRIT
                ? "fixed"
                : "kept"
              : found && i === CULPRIT
                ? "culprit"
                : rows > 0 && !left.has(i)
                  ? "cleared"
                  : "new";
          return (
            <div key={f.name} className={`film-flag is-${state}`}>
              <span className="name">{f.name}</span>
              <span className="value">
                <s>{f.old}</s>
                <b>{f.next}</b>
              </span>
              <span className="mark">
                {state === "culprit" ? "culprit" : state === "cleared" ? "ruled out" : state === "kept" ? "kept" : state === "fixed" ? "fixed for tier 0" : " "}
              </span>
            </div>
          );
        })}
      </div>

      <div className="film-stage">
        <div className={`film-replays${proposed ? " back" : ""}`}>
          <p className="film-count">
            {counts.map((n, i) => (
              <span key={i} className={i === counts.length - 1 ? "now" : undefined}>
                {i > 0 && <i aria-hidden>→</i>}
                {n}
              </span>
            ))}
            <em>{counts[counts.length - 1] === 1 ? "suspect left" : "suspects"}</em>
          </p>
          <ol>
            {REPLAYS.map((r, k) => (
              <li key={k} className={k < rows ? "in" : undefined}>
                <span className="label">{r.label}</span>
                {FLAGS.map((_, i) => {
                  const on = r.on.includes(i);
                  const tone = !on ? "off" : found && i === CULPRIT ? "culprit" : left.has(i) ? "open" : "cleared";
                  return (
                    <span key={i} className="cell">
                      <span className={`pip pip-${tone}`} />
                    </span>
                  );
                })}
                <span className={`tally tally-${r.outcome}`}>{r.tally}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className={`film-ask${proposed ? " in" : ""}${verified ? " done" : ""}`} aria-hidden={!proposed}>
          <p className="film-ask-head">
            <span className="scope scope-segment">Segment override</span>
            <b>tier0_production</b> only
          </p>
          <pre className="diff">
            <div className="del">
              <span>−</span>
              <span>prompt_version = v2_fast</span>
            </div>
            <div className="ins">
              <span>+</span>
              <span>prompt_version = v1_strict</span>
            </div>
          </pre>
          <div className="film-ask-foot">
            <span className={`film-btn${pressed ? " pressed" : ""}`}>
              <Icon name="check" size={14} />
              {verified ? "Approved" : "Approve and apply"}
            </span>
            <span className={`film-verified${verified ? " in" : ""}`}>
              <Icon name="checkCircle" size={15} />
              Verified by read-back
            </span>
            <svg className={`film-cursor${aiming ? " at" : ""}${pressed ? " down" : ""}${verified ? " gone" : ""}`} width="18" height="18" viewBox="0 0 24 24" aria-hidden>
              <path d="M5 3l14 8-6.5 1.6L9.6 19z" fill="#f4f4f5" stroke="#0a0a0b" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>

      <figcaption className="film-acts">
        {ACTS.map((a, i) => (
          <button key={a.title} type="button" className={i === act ? "on" : i < act ? "past" : undefined} onClick={() => jump(a.start)} aria-current={i === act ? "step" : undefined}>
            <span className="n">0{i + 1}</span>
            <span className="t">{a.title}</span>
          </button>
        ))}
      </figcaption>
      <p className="film-source">Recorded run opspilot-eval-1, played back</p>
    </figure>
  );
}
