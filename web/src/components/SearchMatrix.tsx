import type { FlagChange, TestOutcome, TestResult } from "@/lib/types";
import { suspectsLeft } from "./SearchLattice";

const PHASE_LABEL: Record<TestResult["phase"], string> = {
  reproduce: "Reproduce",
  search: "Search",
  escalate: "More runs",
  confirm: "Confirm",
  validate: "Validate repair",
  post_write: "After write",
};

const OUTCOME_LABEL: Record<TestOutcome, string> = {
  PASS: "Pass",
  FAIL: "Fail",
  INCONCLUSIVE: "Inconclusive",
};

/** One row per tested configuration; a dot marks each release change that row applied. */
export function SearchMatrix({
  suspects,
  steps,
  culprits,
}: {
  suspects: FlagChange[];
  steps: TestResult[];
  culprits: FlagChange[];
}) {
  const culpritFlags = new Set(culprits.map((c) => c.flag));
  const searchRuns = steps
    .filter((s) => s.phase === "search" || s.phase === "escalate")
    .reduce((sum, s) => sum + s.runs, 0);
  const exhaustive = 2 ** suspects.length * 3;
  const done = culprits.length > 0;
  // the same reading as the search panel: a failing replay narrows the suspects to what it applied
  const left = suspectsLeft(suspects, steps);

  return (
    <>
      {steps.length === 0 && <p className="muted">No replays yet. Rows appear as the sandbox tests each configuration.</p>}
      <div className="table-wrap" hidden={steps.length === 0}>
        <table className="matrix">
          <thead>
            <tr>
              <th scope="col">Step</th>
              {suspects.map((s) => (
                <th key={s.flag} scope="col" className={`flag-col${culpritFlags.has(s.flag) ? " culprit" : ""}`}>
                  <code>{s.flag}</code>
                  {culpritFlags.has(s.flag) && <span className="sr-only"> (culprit)</span>}
                </th>
              ))}
              <th scope="col">Runs</th>
              <th scope="col">Failed</th>
              <th scope="col">Result</th>
            </tr>
          </thead>
          <tbody>
            {steps.map((step, i) => {
              const applied = new Set(step.changes.map((c) => c.flag));
              const override = Object.keys(step.config.segment_overrides).length > 0;
              const hit = step.changes.some((c) => culpritFlags.has(c.flag));
              return (
                <tr key={i} className={step.phase === "confirm" && hit ? "confirm-row" : undefined}>
                  <td>
                    {PHASE_LABEL[step.phase]}
                    {step.changes.length === 0 && <span className="phase-note">baseline, no release changes</span>}
                    {override && <span className="phase-note">with segment override</span>}
                    {!step.fresh && <span className="phase-note">cached</span>}
                  </td>
                  {suspects.map((s) => (
                    <td key={s.flag} className={`dot-cell${culpritFlags.has(s.flag) ? " culprit-col" : ""}`}>
                      {applied.has(s.flag) && (
                        <>
                          <span className={`pip pip-${culpritFlags.has(s.flag) ? "culprit" : done || !left.has(s.flag) ? "cleared" : "open"}`} aria-hidden />
                          <span className="sr-only">applied</span>
                        </>
                      )}
                    </td>
                  ))}
                  <td className="num">{step.runs}</td>
                  <td className="num">{step.failures}</td>
                  <td>
                    <span className={`result result-${step.outcome}`}>{OUTCOME_LABEL[step.outcome]}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {suspects.length > 0 && (
        <p className="footnote">
          {!done && (
            <span className="legend">
              <span className="pip pip-open" aria-hidden /> applied, still a suspect
            </span>
          )}
          <span className="legend">
            <span className="pip pip-cleared" aria-hidden /> applied, ruled out
          </span>
          {done && (
            <span className="legend">
              <span className="pip pip-culprit" aria-hidden /> applied, the culprit
            </span>
          )}
          {searchRuns} search runs{done ? "" : " so far"}. Trying every combination would take {2 ** suspects.length}{" "}
          configurations × 3 = {exhaustive} runs.
        </p>
      )}
    </>
  );
}
