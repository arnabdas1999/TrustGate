"use client";

import { useState } from "react";
import { ApiError, api } from "@/lib/api";
import { KIND_LABEL, formatValue } from "@/lib/format";
import { useApproverSession, useNow } from "@/lib/hooks";
import { releaseValue, splitExplanation } from "@/lib/proposal";
import type { Investigation, Proposal } from "@/lib/types";
import { Icon } from "./Icon";

const DONE_COPY: Record<string, string> = {
  approved: "Approved. The gate is writing the change.",
  applied: "Written. Reading back what Flagsmith serves…",
  verified: "Verified by read-back: Flagsmith serves this change.",
  rejected: "Rejected. Nothing was written.",
  expired: "Expired. Nothing was written.",
  stale: "Refused: Flagsmith changed since the proposal.",
  failed: "Not confirmed by the read-back.",
};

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
}: {
  investigation: Investigation;
  proposal: Proposal;
  rollbackOf: string | null;
  onApproved: () => void;
  onChanged: () => void;
  /** Two short lines of proof, shown above the diff so the approver need not change tabs. */
  proof?: string[];
}) {
  const { session, login, logout } = useApproverSession();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"login" | "approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [whole, setWhole] = useState(false);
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

      {rollbackOf && (
        <p className="approve-note">
          Undoes <code>{rollbackOf}</code>, which was written but not confirmed. It needs its own approval.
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
                    {KIND_LABEL[proposal.candidate.kind]}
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
          <p className={whole ? "whole" : undefined}>{summary}</p>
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
          Nothing is written to Flagsmith until you approve. The gate then sends exactly this change, once.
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

      {!waiting && proposal.state !== "verified" && (
        <p className={`approve-done approve-done-${proposal.state}`} role="status">
          <Icon name={proposal.state === "failed" || proposal.state === "stale" ? "x" : "info"} />
          {DONE_COPY[proposal.state] ?? proposal.state}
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
