"use client";

import { useEffect, useRef, useState } from "react";
import {
  KIND_LABEL,
  MODE_HINT,
  MODE_LABEL,
  durationMs,
  evidenceLine,
  formatDuration,
  formatUsd,
  formatValue,
  percent,
} from "@/lib/format";
import { chosenCandidateIndex, describeCandidate, splitExplanation } from "@/lib/proposal";
import type { AuditEntry, Investigation, McpCall, Proposal } from "@/lib/types";
import { Icon } from "./Icon";
import { Prose } from "./Prose";
import { SearchMatrix } from "./SearchMatrix";
import { ToolCallLog } from "./ToolCallLog";

/** Everything behind the scene, for the reviewer who wants the numbers: a slide-over panel. */
export function EvidenceDrawer({
  open,
  onClose,
  investigation: inv,
  proposal,
  calls,
  audit,
  activeMs,
}: {
  open: boolean;
  onClose: () => void;
  investigation: Investigation;
  proposal: Proposal | null;
  calls: McpCall[];
  audit: AuditEntry[];
  activeMs: number;
}) {
  const panel = useRef<HTMLElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const chosen = proposal?.candidate;
  const chosenIndex = chosen ? chosenCandidateIndex(inv.candidates, chosen) : -1;
  const validation = chosen?.validation;
  // A rollback proposal (its explanation starts with the orchestrator's ROLLBACK_PREFIX) means the
  // repair was written and not served. Its validation ran before that write, so on a rollback or a
  // failed run the evidence line is a "before" fact, not a success mark.
  const isRollback = (proposal?.explanation ?? "").startsWith("Rollback of");
  const beforeWrite = isRollback || inv.status === "failed";
  const rolledFlag = proposal?.candidate.ops[0]?.feature;
  // name the repair, not its internal proposal id
  const card = splitExplanation(
    proposal?.explanation?.replace(
      /^Rollback of \S+?:/,
      rolledFlag ? `Rollback of the repair to ${rolledFlag}:` : "Rollback of the repair:",
    ),
  );
  const verified = proposal?.state === "verified";

  return (
    <>
      <div className={`scrim${open ? " scrim-open" : ""}`} onClick={onClose} aria-hidden />
      <aside
        ref={panel}
        className={`drawer${open ? " drawer-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Evidence"
        aria-hidden={!open}
        tabIndex={-1}
        inert={!open}
      >
        <header className="drawer-head">
          <h2>Evidence</h2>
          <button className="ghost icon-btn" onClick={onClose} aria-label="Close evidence">
            <Icon name="x" />
          </button>
        </header>

        <div className="drawer-body">
          {(card.cause || validation || card.llm || card.plain) && (
            <section className="why">
              <h3>Why this repair</h3>
              {card.cause && (
                <p className="why-cause">
                  <span className="src-tag">Written by code</span>
                  {card.cause.replace(/\.$/, "")}.
                </p>
              )}
              {validation && (
                <p className={`evidence-line${beforeWrite ? " evidence-before" : ""}`}>
                  <Icon name={beforeWrite ? "info" : "checkCircle"} />
                  {beforeWrite && "Before the write: "}
                  {evidenceLine(validation.runs, validation.failures, validation.distinct_behaviours)}
                </p>
              )}
              {(card.llm || card.plain) && (
                <p className="why-llm">
                  <span className={`src-tag${card.llm ? " llm-tag" : ""}`}>
                    {card.llm ? "Investigator's summary · LLM-written" : "Explanation"}
                  </span>
                  <Prose text={card.llm ?? card.plain ?? ""} />
                </p>
              )}
            </section>
          )}

          <section>
            <h3>
              How the search narrowed it down
              <span className="mode-tag" title={MODE_HINT[inv.mode]}>
                {MODE_LABEL[inv.mode]}
              </span>
            </h3>
            <SearchMatrix suspects={inv.suspects} steps={inv.steps} culprits={inv.culprit_set} />
          </section>

          {inv.candidates.length > 0 && (
            <section>
              <h3>Repairs tested, narrowest first</h3>
              <p className="section-note">
                Held-out: other recorded cases the repair must not break. Saving kept: how much of the release&apos;s cost saving survives.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Option</th>
                      <th scope="col">Change</th>
                      <th scope="col">Held-out</th>
                      <th scope="col">Saving kept</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inv.candidates.map((c, i) => (
                      <tr key={i} className={i === chosenIndex ? "chosen" : undefined}>
                        <td>
                          {KIND_LABEL[c.kind]}
                          {i === chosenIndex && <span className="chosen-tag">{verified ? "applied" : "proposed"}</span>}
                        </td>
                        <td>{describeCandidate(c, inv)}</td>
                        <td className="num">
                          {c.heldout_passes ?? "—"}/{c.heldout_runs ?? "—"}
                        </td>
                        <td className="num">{percent(c.cost_kept)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {calls.length > 0 && (
            <details className="fold">
              <summary>
                <h3>The exact call the gate sends to Flagsmith&apos;s MCP server</h3>
                <span>{calls.length === 1 ? calls[0].tool : `${calls.length} calls`}</span>
              </summary>
              <div className="call">
                <button
                  className="ghost copy"
                  onClick={() => {
                    void navigator.clipboard?.writeText(JSON.stringify(calls, null, 2));
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1400);
                  }}
                >
                  <Icon name={copied ? "check" : "copy"} size={14} />
                  {copied ? "Copied" : "Copy"}
                </button>
                <pre>{JSON.stringify(calls, null, 2)}</pre>
              </div>
            </details>
          )}

          {proposal && proposal.readback.length > 0 && (
            <details className="fold">
              <summary>
                <h3>What Flagsmith serves now</h3>
                <span>{proposal.readback.length} read back</span>
              </summary>
              <p className="section-note">
                Read back from Flagsmith after the write{verified ? "; the change is also in the environment document" : ""}.
                The agent is not re-run after the write.
              </p>
              <ul className="readback">
                {proposal.readback.map((r, i) => (
                  <li key={i}>
                    <code>{r.identity.identifier}</code>
                    {Object.entries(r.values).map(([flag, value]) => (
                      <span key={flag}>
                        {flag} = <strong>{formatValue(value)}</strong>
                      </span>
                    ))}
                    {r.from_default_handler && <span className="error">default handler: not verified</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <details className="fold">
              <summary>
                <h3>Gate activity</h3>
                <span>{audit.length} entries, {audit.filter((e) => e.action === "refused").length} refused</span>
              </summary>
            <ToolCallLog entries={audit} />
          </details>

          <dl className="drawer-stats">
            <div>
              <dt>Time to verified fix</dt>
              <dd className="num">{formatDuration(durationMs(inv.timestamps.alert, inv.timestamps.verified))}</dd>
            </div>
            <div>
              <dt>Your time</dt>
              {/* under a second of activity on a verified fix means the approval time wasn't captured
                  (e.g. an imported run), so say that instead of "0s" */}
              <dd className="num">{verified && activeMs < 1000 ? "not recorded" : formatDuration(activeMs)}</dd>
            </div>
            <div>
              <dt>Runs</dt>
              <dd className="num">
                {inv.runs_used}/{inv.budget_runs}
              </dd>
            </div>
            <div>
              <dt>Spent</dt>
              <dd className="num">
                {formatUsd(inv.usd_used)}
                <span className="of"> of {formatUsd(inv.budget_usd)}</span>
              </dd>
            </div>
          </dl>
        </div>
      </aside>
    </>
  );
}
