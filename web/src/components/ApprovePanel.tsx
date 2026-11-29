"use client";

import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { KIND_LABEL, formatClock, formatValue } from "@/lib/format";
import { useApproverSession, useNow } from "@/lib/hooks";
import { releaseValue, splitExplanation } from "@/lib/proposal";
import type { AuditEntry, Investigation, McpCall, Proposal } from "@/lib/types";
import { Icon } from "./Icon";
import { Prose } from "./Prose";

const DONE_COPY: Record<string, string> = {
  approved: "Approved. The gate is writing the change.",
  applied: "Written. Reading back what Flagsmith serves…",
  verified: "Verified by read-back: Flagsmith serves this change.",
  rejected: "Rejected. Nothing was written.",
  expired: "Expired. Nothing was written.",
  stale: "Refused: Flagsmith changed since the proposal.",
  failed: "Not confirmed by the read-back.",
};

/** A gate record in words. The actor is "investigator", "executor" or the approver's name. */
function recordLine(e: AuditEntry): string {
  switch (e.action) {
    case "approve":
      return `Approved by ${e.actor}`;
    case "reject":
      return `Rejected by ${e.actor}`;
    case "write":
      return "Gate wrote the change";
    case "refused":
      return "Gate refused";
    case "read":
      return "Gate read";
    default:
      return `${e.actor} ${e.action}`;
  }
}

function countdown(ms: number): string {
  if (ms <= 0) return "expired";
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The one place an action lives: the exact change as a diff, then sign in, approve or reject. */
export function ApprovePanel({
  investigation,
  proposal,
  rollbackOf,
  onApproved,
  onChanged,
  proof = [],
  calls = [],
  audit = [],
  onEvidence,
}: {
  investigation: Investigation;
  proposal: Proposal;
  rollbackOf: string | null;
  onApproved: () => void;
  onChanged: () => void;
  /** Two short lines of proof, shown above the diff so the approver need not change tabs. */
  proof?: string[];
  /** The MCP call the gate sends for this proposal, and what the gate recorded about it. */
  calls?: McpCall[];
  audit?: AuditEntry[];
  onEvidence?: () => void;
}) {
  const { session, login, logout } = useApproverSession();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"login" | "approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
  const [copied, setCopied] = useState<number | null>(null);
  // One `flagsmith eval` per identity the gate read back: the same question, asked with
  // Flagsmith's own tool. The page builds the command; it does not run it.
  const checks = proposal.readback.slice(0, 2).flatMap((r) =>
    Object.keys(r.values).map(
      (flag) =>
        `flagsmith eval ${flag} --identity ${r.identity.identifier}` +
        Object.entries(r.identity.traits)
          .map(([k, v]) => ` --trait ${k}=${v}`)
          .join(""),
    ),
  );
  // what the gate recorded about this proposal: who approved it, and what was written
  const records = audit.filter((e) => e.proposal_id === proposal.id);
  // who is in a segment, as the gate read it from Flagsmith (its log keeps the rule)
  const ruleOf = (segment: string): string | null => {
    const read = audit.find((e) => e.tool === "get_project_segment" && e.args?.segment === segment && e.result);
    return read?.result ? read.result.replace(/==/g, "=").replace(/\bAND\b/g, "and").replace(/\bOR\b/g, "or") : null;
  };
  const now = useNow();
  const waiting = proposal.state === "proposed";
  const left = new Date(proposal.expires_at).getTime() - now;
  // the rollback note below already says what a rollback's explanation says
  const card = splitExplanation(rollbackOf ? null : proposal.explanation);
  const summary = card.llm ?? card.plain;

  async function run(kind: "login" | "approve" | "reject", action: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
      if (kind === "approve") onApproved();
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && kind !== "login") {
        // the sign-in is no longer valid (it expired, or the server restarted): ask for it again
        logout();
        setError("Your sign-in has expired. Sign in again to approve or reject.");
        return;
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }

  const title = rollbackOf
    ? waiting
      ? "Approve the rollback"
      : "Rollback"
    : waiting
      ? "Approve this change"
      : "The change";

  return (
    <section className={`hud-card approve${waiting ? " approve-waiting" : ""}`} aria-label="Approval">
      <header className="approve-head">
        <h2>
          <Icon name={rollbackOf ? "undo" : "shield"} size={16} />
          {title}
        </h2>
        {waiting && now > 0 && (
          <span className="countdown num">
            <span className="countdown-label">Expires in</span>
            {countdown(left)}
          </span>
        )}
      </header>

      {!waiting && proposal.state === "verified" && (
        <p className="approve-result" role="status">
          <Icon name="checkCircle" size={26} />
          <span>
            <b>Fixed.</b>{" "}
            {proposal.candidate.ops.length === 1 && proposal.candidate.ops[0].tool !== "delete_feature_segment"
              ? `Flagsmith serves ${formatValue(proposal.candidate.ops[0].value)} ${proposal.candidate.ops[0].segment ? `to ${proposal.candidate.ops[0].segment}` : "to everyone"}.`
              : "Flagsmith serves this change."}
            <small>Verified by read-back. The agent was not re-run after the write.</small>
          </span>
        </p>
      )}

      {rollbackOf && (
        <p className="approve-note">
          Undoes the repair that was written but not served. It needs its own approval.
        </p>
      )}

      {proposal.candidate.kind === "segment_override" && !rollbackOf && (
        <p className="term-help">
          <b>Segment override:</b> the flag changes only for identities in this segment. Everyone else keeps the release.
        </p>
      )}

      {proof.length > 0 && (
        <ul className="proof">
          {proof.map((line) => (
            <li key={line}>
              <Icon name="check" size={14} />
              {line}
            </li>
          ))}
        </ul>
      )}

      <div className="diffs">
        {proposal.candidate.ops.map((op, i) => {
          // a rollback removes the override the failed repair wrote: that was the flag's baseline value
          const baseline = investigation.suspects.find((s) => s.flag === op.feature)?.old ?? undefined;
          const before = op.tool === "delete_feature_segment" ? (op.value ?? baseline) : releaseValue(investigation, op.feature);
          const after = op.tool === "delete_feature_segment" ? null : op.value;
          return (
            <div key={i} className="diff-card">
              <div className="diff-meta">
                <strong>{op.feature}</strong>
                <span className="diff-scope">
                  <span className={`scope scope-${op.segment ? "segment" : "everyone"}`}>
                    {rollbackOf ? "Rollback" : KIND_LABEL[proposal.candidate.kind]}
                  </span>
                  {op.segment ? (
                    <>
                      <b>{op.segment}</b> only
                    </>
                  ) : (
                    <b>everyone</b>
                  )}
                  <span className="diff-env">in {op.environment}</span>
                </span>
                {op.segment && ruleOf(op.segment) && (
                  <span className="diff-rule">
                    {op.segment}: <code>{ruleOf(op.segment)}</code>
                  </span>
                )}
              </div>
              <pre className="diff">
                {before !== undefined && (
                  <div className="del">
                    <span>−</span>
                    <span>{formatValue(before)}</span>
                  </div>
                )}
                <div className="ins">
                  <span>+</span>
                  <span>{after === null ? "(override removed)" : formatValue(after)}</span>
                </div>
              </pre>
            </div>
          );
        })}
      </div>

      {summary && (
        <div className="summary">
          <h3 className="story-label">
            {card.llm ? (
              <>
                Investigator&apos;s summary <span className="llm-tag">LLM-written</span>
              </>
            ) : (
              "Explanation"
            )}
          </h3>
          <p className={whole ? "whole" : undefined}>
            <Prose text={summary} />
          </p>
          {summary.length > 190 && (
            <button type="button" className="ghost more" onClick={() => setWhole((w) => !w)} aria-expanded={whole}>
              {whole ? "Show less" : "Show all"}
            </button>
          )}
        </div>
      )}

      {waiting && (
        <p className="approve-pledge">
          <Icon name="lock" size={14} />
          <span>
            Nothing is written to Flagsmith until you approve. The gate then sends exactly this change, once
            {calls.length > 0 && (
              <>
                , as {calls.length === 1 ? "one call" : `${calls.length} calls`} to Flagsmith&apos;s MCP server: <code>{calls[0].tool}</code>
              </>
            )}
            .
          </span>
        </p>
      )}

      {waiting && !session && (
        <form
          className="approve-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!password) {
              setError("Enter the approver password.");
              document.getElementById("approver-password")?.focus();
              return;
            }
            void run("login", async () => {
              await login(password);
              setPassword("");
            });
          }}
        >
          <label htmlFor="approver-password">Approver password</label>
          <div className="approve-row">
            <input
              id="approver-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
            <button type="submit" className="primary" disabled={busy !== null}>
              <span className="label">{busy === "login" ? "Signing in…" : "Sign in"}</span>
            </button>
          </div>
        </form>
      )}

      {waiting && session && (
        <div className="approve-actions">
          <button
            className={`primary approve-btn${busy === "approve" ? " busy" : ""}`}
            disabled={busy !== null}
            onClick={() => void run("approve", () => api.approve(proposal.id, session.token))}
          >
            <Icon name="check" />
            <span className="label">{busy === "approve" ? "Opening the gate…" : "Approve and apply"}</span>
          </button>
          <span className="spacer" />
          <button
            className="reject"
            disabled={busy !== null}
            onClick={() => void run("reject", () => api.reject(proposal.id, session.token))}
          >
            Reject
          </button>
        </div>
      )}

      {waiting && session && (
        <p className="signed-as">
          Signed in as {session.approver} ·{" "}
          <button className="ghost" onClick={logout}>
            sign out
          </button>
        </p>
      )}

      {!waiting && (calls.length > 0 || records.length > 0) && (
        <div className="receipt">
          <h3 className="story-label">What the gate did</h3>
          {calls.map((call, i) => (
            <p key={i} className="receipt-call">
              <span>{proposal.state === "verified" || proposal.state === "applied" ? "Sent to" : "Call for"} Flagsmith&apos;s MCP server</span>
              <code>{call.tool}</code>
            </p>
          ))}
          {records.length > 0 && (
            <ul className="receipt-log">
              {records.map((e, i) => (
                <li key={i}>
                  <span className="log-time">{formatClock(e.ts)}</span>
                  <b>{recordLine(e)}</b>
                  {/* the call is named above; here, only what the gate recorded as the outcome */}
                  <span>{(e.result ?? "").replace(/\s*\(mock\)$/, "")}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="receipt-hash">
            Payload hash <code>{proposal.payload_hash.slice(0, 12)}</code>
            {onEvidence && (
              <button type="button" className="ghost more" onClick={onEvidence}>
                Full call and gate log
              </button>
            )}
          </p>
        </div>
      )}

      {proposal.state === "verified" && checks.length > 0 && (
        <div className="cli">
          <h3 className="story-label">Check it yourself with Flagsmith&apos;s CLI</h3>
          {checks.map((cmd, i) => (
            <div key={cmd} className="cli-row">
              <code>{cmd}</code>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  void navigator.clipboard?.writeText(cmd);
                  setCopied(i);
                  setTimeout(() => setCopied(null), 1400);
                }}
              >
                <Icon name={copied === i ? "check" : "copy"} size={14} />
                {copied === i ? "Copied" : "Copy"}
              </button>
            </div>
          ))}
          <p className="cli-note">
            Needs the environment&apos;s server-side key in <code>FLAGSMITH_ENVIRONMENT_KEY</code>. It should print what the gate read back.
          </p>
        </div>
      )}

      {!waiting && proposal.state !== "verified" && (
        <p className={`approve-done approve-done-${proposal.state}`} role="status">
          <Icon name={proposal.state === "failed" || proposal.state === "stale" ? "x" : "info"} />
          {/* an expired rollback leaves the written repair in place, so "nothing was written" would be false */}
          {rollbackOf && proposal.state === "expired"
            ? "Expired. The repair that was written is still in place."
            : (DONE_COPY[proposal.state] ?? proposal.state)}
        </p>
      )}

      {error && (
        <p className="approve-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
