"use client";

import { MODE_HINT, MODE_LABEL } from "@/lib/format";
import type { FlagChange, Investigation, TestResult } from "@/lib/types";
import { Icon } from "./Icon";

const PHASE: Record<TestResult["phase"], string> = {
  reproduce: "Reproduce",
  search: "Search",
  escalate: "More runs",
  confirm: "Confirm",
  validate: "Validate fix",
  post_write: "After write",
};

const MAX_ROWS = 14;

/** Flags still under suspicion after a list of replays. Every failing configuration has to
 * contain the cause, so each one cuts the suspects down to the changes it applied. A passing
 * subset clears nothing by itself: the cause may be two flags that only fail together. */
export function suspectsLeft(suspects: FlagChange[], steps: TestResult[]): Set<string> {
  let left = new Set(suspects.map((s) => s.flag));
  for (const step of steps) {
    if (step.outcome !== "FAIL" || step.changes.length === 0) continue;
    if (step.phase === "validate" || step.phase === "post_write") continue;
    const applied = new Set(step.changes.map((c) => c.flag));
    const next = new Set([...left].filter((f) => applied.has(f)));
    if (next.size > 0) left = next;
  }
  return left;
}

/** How the suspect count fell, replay by replay: [5, 2, 1]. */
function narrowing(suspects: FlagChange[], steps: TestResult[]): number[] {
  const counts = [suspects.length];
  for (let i = 1; i <= steps.length; i++) {
    const n = suspectsLeft(suspects, steps.slice(0, i)).size;
    if (n !== counts[counts.length - 1]) counts.push(n);
  }
  return counts;
}

/**
 * The search as a dot lattice: one column per changed flag, one row per sandbox replay. A lit
 * dot means that replay applied the change. Columns go dark as failing replays rule flags out,
 * so the eye lands on the one that is left. The scrubber steps back through the recorded
 * replays; the line-up in the scene follows it.
 */
export function SearchLattice({
  investigation: inv,
  shown,
  playing,
  live,
  selected,
  onSelect,
  onScrub,
  onPlay,
}: {
  investigation: Investigation;
  /** How many replays are on show (the scrubber's position). */
  shown: number;
  playing: boolean;
  /** The investigation is still running: rows arrive by themselves, so there is nothing to replay. */
  live: boolean;
  selected: number | null;
  onSelect: (i: number | null) => void;
  onScrub: (n: number) => void;
  onPlay: () => void;
}) {
  const { suspects, steps } = inv;
  const total = steps.length;
  const visible = steps.slice(0, shown);
  const atEnd = shown >= total;
  const left = suspectsLeft(suspects, visible);
  const culprits = new Set(inv.culprit_set.map((c) => c.flag));
  const found = atEnd && culprits.size > 0;
  const counts = narrowing(suspects, visible);
  const firstRow = Math.max(0, visible.length - MAX_ROWS);
  // one rule for an applied cell's dot, so the key names exactly the states the grid shows
  // (only suspect columns have cells, so a flag outside them adds nothing to the key)
  const cellState = (flag: string) =>
    found ? (culprits.has(flag) ? "culprit" : "cleared") : left.has(flag) ? "open" : "cleared";
  const suspectFlags = new Set(suspects.map((s) => s.flag));
  const shownStates = new Set(
    visible.flatMap((s) => s.changes.map((c) => c.flag)).filter((f) => suspectFlags.has(f)).map(cellState),
  );
  const shows = {
    open: shownStates.has("open"),
    cleared: shownStates.has("cleared"),
    culprit: shownStates.has("culprit"),
  };
  const columns = { "--cols": suspects.length } as React.CSSProperties;

  return (
    <section className={`hud-card lattice${suspects.length <= 5 ? " lattice-few" : ""}`} aria-label="The search" style={columns}>
      <header className="lattice-head">
        <h2 className="eyebrow">
          The search
          <span className="mode-tag" title={MODE_HINT[inv.mode]}>
            {MODE_LABEL[inv.mode]}
          </span>
        </h2>
        <p className="lattice-count" aria-live="polite">
          {counts.map((n, i) => (
            <span key={i} className={i === counts.length - 1 ? "now" : undefined}>
              {i > 0 && <i aria-hidden>→</i>}
              {n}
            </span>
          ))}
          <em>{counts[counts.length - 1] === 1 ? "suspect" : "suspects"}</em>
        </p>
      </header>

      <p className="lattice-mode">{MODE_HINT[inv.mode]}</p>

      {/* the key is built from what the grid is showing right now, with its own numbers */}
      <ul className="lattice-key">
        {shows.open && (
          <li>
            <span className="pip pip-open" aria-hidden /> applied, still a suspect
          </li>
        )}
        {shows.cleared && (
          <li>
            <span className="pip pip-cleared" aria-hidden /> applied, ruled out
          </li>
        )}
        {shows.culprit && (
          <li>
            <span className="pip pip-culprit" aria-hidden /> applied, the culprit
          </li>
        )}
        {(["FAIL", "PASS", "INCONCLUSIVE"] as const).map((outcome) => {
          const step = visible.find((s) => s.outcome === outcome);
          if (!step) return null;
          return (
            <li key={outcome}>
              <span className={`tally tally-${outcome}`}>
                {step.failures}/{step.runs}
                {/* a pass and an inconclusive can both read 0/3: the "?" tells them apart without colour */}
                {outcome === "INCONCLUSIVE" && <span aria-hidden> ?</span>}
              </span>{" "}
              {outcome === "FAIL" ? "runs failed" : outcome === "PASS" ? "failed: passed" : "failed: inconclusive, too few runs"}
            </li>
          );
        })}
      </ul>

      <div className="lattice-grid">
        <div className="lattice-row lattice-flags">
<span aria-hidden />
          {suspects.map((s) => {
            const state = found ? (culprits.has(s.flag) ? "culprit" : "cleared") : left.has(s.flag) ? "open" : "cleared";
            return (
              <span key={s.flag} className={`flag flag-${state}`} title={s.flag}>
                {s.flag
                  .split("_")
                  .map((part, i) => (
                    <span key={i}>
                      {i > 0 && "_"}
                      {i > 0 && <wbr />}
                      {part}
                    </span>
                  ))}
                <span className="sr-only">{state === "culprit" ? " (culprit)" : state === "cleared" ? " (ruled out)" : ""}</span>
              </span>
            );
          })}
<span aria-hidden />
        </div>

        {firstRow > 0 && <p className="lattice-more">{firstRow} earlier replays are in Evidence</p>}
        {visible.length === 0 && <p className="lattice-more">No replays yet</p>}

        {visible.slice(firstRow).map((step, k) => {
          const i = firstRow + k;
          const applied = new Set(step.changes.map((c) => c.flag));
          return (
            <button
              key={i}
              type="button"
              className={`lattice-row lattice-step${selected === i ? " on" : ""}`}
              aria-pressed={selected === i}
              onClick={() => onSelect(selected === i ? null : i)}
            >
              <span className="phase">
                {PHASE[step.phase]}
              </span>
              {suspects.map((s) => {
                const on = applied.has(s.flag);
                const state = on ? cellState(s.flag) : "off";
                return (
                  <span key={s.flag} className="cell">
                    <span className={`pip pip-${state}`} aria-hidden />
                    <span className="sr-only">{on ? "applied" : "not applied"}</span>
                  </span>
                );
              })}
              <span className={`tally tally-${step.outcome}`}>
                {step.failures}/{step.runs}
                {step.outcome === "INCONCLUSIVE" && <span aria-hidden> ?</span>}
                <span className="sr-only"> runs failed, {step.outcome.toLowerCase()}</span>
              </span>
            </button>
          );
        })}
      </div>

      <footer className="lattice-foot">
        {live ? (
          <p className="lattice-live">
            <span className="pill-dot" aria-hidden />
            Live: replays appear as the sandbox finishes them
          </p>
        ) : (
          <>
            <button type="button" className="play" onClick={onPlay} aria-label={playing ? "Pause the replay" : "Replay the search"}>
              <Icon name={playing ? "pause" : "play"} size={14} />
            </button>
            <input
              type="range"
              min={0}
              max={total}
              step={1}
              value={shown}
              onChange={(e) => onScrub(Number(e.target.value))}
              aria-label="Replays shown"
              aria-valuetext={`${shown} of ${total} replays`}
              style={{ "--at": total ? shown / total : 1 } as React.CSSProperties}
            />
            <span className="lattice-step-count num">
              {shown}/{total}
            </span>
            <span className="recorded">{atEnd ? "Recorded run" : "Replaying the recorded run"}</span>
          </>
        )}
      </footer>
    </section>
  );
}
