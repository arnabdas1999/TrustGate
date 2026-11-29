import type { InvestigationStatus } from "@/lib/types";
import { Icon, type IconName } from "./Icon";

type Tone = "green" | "grey" | "red" | "blue";

const TONE_ICON: Record<Tone, IconName> = {
  green: "checkCircle",
  grey: "info",
  red: "x",
  blue: "info",
};

/** One plain sentence on what the current status means and what the human can do. */
function describe(status: InvestigationStatus, hasRollback: boolean): [Tone, string] | null {
  switch (status) {
    case "capturing":
    case "reproducing":
      return ["blue", "Reproducing the failure in the sandbox."];
    case "searching":
      return ["blue", "Searching for the smallest set of flag changes that causes the failure."];
    case "validating":
      return ["blue", "Testing repairs, narrowest first, on the incident and held-out cases."];
    case "proposed":
      return null; // the page itself is the ask
    case "approved":
      return ["blue", "Approved. The gate is writing the change to Flagsmith."];
    case "applied":
      return ["blue", "Written to Flagsmith. Reading back what Flagsmith serves for the incident identity (up to 60 s)."];
    case "verified":
      return [
        "green",
        "Verified by read-back: Flagsmith serves the fix for the incident identity, and the change is in the environment document. The agent was not re-run after the write.",
      ];
    case "failed":
      return hasRollback
        ? ["red", "The repair was written, but Flagsmith did not serve it as expected. A rollback is ready for your approval."]
        : ["red", "The investigation failed. Nothing further will be written without a new approval."];
    case "stale":
      return ["grey", "Flagsmith changed after the proposal, so the gate refused it. Nothing was written."];
    case "expired":
      // with a rollback, the repair *was* written before this (rollback) approval ran out
      if (hasRollback) {
        return [
          "grey",
          "The rollback expired before anyone approved it. The repair that was written is still in place; open Evidence to see what Flagsmith serves.",
        ];
      }
      return ["grey", "The approval window passed before anyone approved. Nothing was written."];
    case "rejected":
      return ["blue", "Rejected. Nothing was written to Flagsmith."];
    case "inconclusive":
      return ["grey", "The search could not settle within its run budget, so no change is proposed."];
    case "not_reproducible":
      return ["grey", "The failure did not reproduce in the sandbox, so no change is proposed."];
  }
}

export function StatusBanner({
  status,
  hasRollback,
  action,
}: {
  status: InvestigationStatus;
  hasRollback: boolean;
  /** Where to go next, when the sentence points somewhere (the rollback tab). */
  action?: { label: string; onClick: () => void };
}) {
  const info = describe(status, hasRollback);
  if (!info) return null;
  const [tone, text] = info;
  return (
    <p className={`notice notice-${tone}`} role="status">
      <Icon name={TONE_ICON[tone]} />
      <span>
        {text}
        {action && (
          <button type="button" className="notice-action" onClick={action.onClick}>
            {action.label}
          </button>
        )}
      </span>
    </p>
  );
}
