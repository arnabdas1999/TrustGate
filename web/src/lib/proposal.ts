import { describeOp } from "./format";
import type { FlagValue, Investigation, RepairCandidate } from "./types";

/** Real candidates from the search carry no ops (only the chosen one is built), so describe
 * them from the culprit set and segment when ops are missing. */
export function describeCandidate(c: RepairCandidate, inv: Investigation): string {
  if (c.kind === "global") {
    const n = inv.suspects.length;
    return n === 1 ? "the 1 changed flag reverted" : `all ${n} changed flags reverted`;
  }
  if (c.ops.length === 1) return describeOp(c.ops[0]);
  if (c.ops.length > 1) return `${c.ops.length} flags changed`;
  const culprits = inv.culprit_set.map((f) => f.flag).join(", ") || "the culprit flags";
  switch (c.kind) {
    case "segment_override":
      return `${culprits} back to baseline for segment ${inv.segment ?? "?"}`;
    case "surgical":
      return `${culprits} back to baseline for everyone`;
  }
}

/** Flags a candidate touches, as a comparable key ("" when the search gave no ops). */
function opsKey(c: RepairCandidate): string {
  return c.ops
    .map((op) => `${op.feature}@${op.segment ?? ""}`)
    .sort()
    .join(",");
}

/** Which candidate is the proposed one. Per-flag surgical options share a kind, so match the
 * flags too (code rebuilds the chosen ops, so compare feature and segment, not the whole op). */
export function chosenCandidateIndex(candidates: RepairCandidate[], chosen: RepairCandidate): number {
  const key = opsKey(chosen);
  const exact = candidates.findIndex((c) => c.kind === chosen.kind && opsKey(c) === key);
  if (exact >= 0) return exact;
  const bare = candidates.findIndex((c) => c.kind === chosen.kind && c.ops.length === 0);
  return bare >= 0 ? bare : candidates.findIndex((c) => c.kind === chosen.kind);
}

/** Mirrors LLM_SUMMARY_LABEL in orchestrator/lifecycle.py: everything after it is LLM wording. */
const LLM_SUMMARY_LABEL = "Investigator's summary:";
const EVIDENCE_LABEL = "Evidence:";

export interface CardText {
  /** Written by code from the search result: which flags, and what the repair reverts. */
  cause: string | null;
  /** Written by code: the evidence line for the validated repair. */
  evidence: string | null;
  /** Written by the LLM; shown after the code-written parts and labelled. */
  llm: string | null;
  /** Text with neither label (fixtures, rollbacks): shown as is, with no claim about its author. */
  plain: string | null;
}

/** Splits a proposal's explanation into its code-written and LLM-written parts, by the labels
 * the orchestrator puts in. Text is never reworded or reordered within a part. */
export function splitExplanation(text: string | null | undefined): CardText {
  const empty: CardText = { cause: null, evidence: null, llm: null, plain: null };
  const whole = (text ?? "").trim();
  if (!whole) return empty;
  const llmAt = whole.indexOf(LLM_SUMMARY_LABEL);
  const code = (llmAt >= 0 ? whole.slice(0, llmAt) : whole).trim();
  const llm = llmAt >= 0 ? whole.slice(llmAt + LLM_SUMMARY_LABEL.length).trim() || null : null;
  const evidenceAt = code.indexOf(EVIDENCE_LABEL);
  if (evidenceAt < 0) return llm ? { ...empty, cause: code || null, llm } : { ...empty, plain: code };
  return {
    cause: code.slice(0, evidenceAt).trim() || null,
    evidence: code.slice(evidenceAt + EVIDENCE_LABEL.length).trim() || null,
    llm,
    plain: null,
  };
}

/** The value a flag has in the release (what the repair replaces), when the diff knows it. */
export function releaseValue(inv: Investigation, flag: string): FlagValue | undefined {
  return inv.suspects.find((s) => s.flag === flag)?.new ?? undefined;
}
