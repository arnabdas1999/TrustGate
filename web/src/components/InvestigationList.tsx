"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { MODE_LABEL, STATUS_LABEL, formatClock } from "@/lib/format";
import { useDemoMode, usePolling, useReducedMotion } from "@/lib/hooks";
import type { Investigation } from "@/lib/types";
import type { HangarItem } from "./arena/Hangar";
import type { Mood } from "./arena/Robot";
import { Icon } from "./Icon";
import { STATUS_TONE, StatusBadge } from "./StatusBadge";

const Hangar = dynamic(() => import("./arena/Hangar"), {
  ssr: false,
  loading: () => <div className="arena arena-loading" aria-hidden />,
});

const TEAM = { opspilot: "#f59e0b", vaultguard: "#14b8a6" } as const;
const AGENT = { opspilot: "OpsPilot", vaultguard: "VaultGuard" } as const;

function mood(inv: Investigation): Mood {
  if (["capturing", "reproducing", "searching", "validating"].includes(inv.status)) return "search";
  if (inv.status === "proposed") return "alert";
  if (inv.status === "verified") return "happy";
  if (["failed", "stale", "inconclusive", "not_reproducible"].includes(inv.status)) return "sad";
  return "idle";
}

const SEARCHING = ["capturing", "reproducing", "searching", "validating"];

function title(inv: Investigation) {
  const agent = AGENT[inv.domain];
  if (inv.culprit_set.length === 1)
    return (
      <>
        <code>{inv.culprit_set[0].flag}</code> broke {agent}
      </>
    );
  if (inv.culprit_set.length > 1)
    return (
      <>
        {inv.culprit_set.map((c, i) => (
          <span key={c.flag}>
            {i > 0 && " + "}
            <code>{c.flag}</code>
          </span>
        ))}{" "}
        together broke {agent}
      </>
    );
  if (SEARCHING.includes(inv.status)) return <>Looking for the flag change that broke {agent}</>;
  return <>{agent} incident: no flag change isolated</>;
}

/** One dot per flag the release changed; the culprits are red. */
function Strip({ inv }: { inv: Investigation }) {
  const culprits = new Set(inv.culprit_set.map((c) => c.flag));
  const found = culprits.size > 0;
  return (
    <div className="case-strip">
      {inv.suspects.map((s) => (
        <span
          key={s.flag}
          className={`pip pip-${culprits.has(s.flag) ? "culprit" : found ? "cleared" : "open"}`}
          title={s.flag}
          aria-hidden
        />
      ))}
      <em>
        {inv.suspects.length} {inv.suspects.length === 1 ? "flag" : "flags"} changed
        {found ? ` → ${culprits.size} to blame` : ""}
        {inv.segment && found ? ` · ${inv.segment}` : ""}
      </em>
    </div>
  );
}

export function InvestigationList() {
  const { data, error } = usePolling(api.investigations, 2000);
  const router = useRouter();
  const reduced = useReducedMotion();
  const demo = useDemoMode();

  const items: HangarItem[] = (data ?? []).slice(0, 4).map((inv) => ({
    id: inv.id,
    team: TEAM[inv.domain],
    agent: AGENT[inv.domain],
    status: STATUS_LABEL[inv.status],
    tone: STATUS_TONE[inv.status],
    mood: mood(inv),
  }));

  return (
    <div className="hangar-page">
      <div className="hangar-stage">
        <Hangar items={items} onOpen={(id) => router.push(`/investigations/${id}`)} motion={!reduced} />
        <nav className="hangar-top" aria-label="TrustGate">
          <Link href="/" className="brand">
            <span className="brand-mark">
              <Icon name="shield" size={15} />
            </span>
            TrustGate
          </Link>
          <span className="chip">Approval-gated repairs for Flagsmith-controlled AI agents</span>
          {demo && <span className="demo-chip">Demo data</span>}
        </nav>
        <div className="hangar-copy">
          <h1>When an AI agent breaks after a flag release</h1>
          <p>
            TrustGate replays it in a sandbox, finds the one flag change that caused it, and changes
            nothing in Flagsmith until you approve the fix. Pick an agent to see its incident.
          </p>
        </div>
      </div>

      <section className="list" aria-label="Incidents">
        <div className="list-head">
          <h2 className="eyebrow">Incidents</h2>
          {data && <span className="eyebrow">{data.length} open or recent</span>}
        </div>
        {!data ? (
          error ? (
            <p className="list-state list-state-error" role="alert">
              <Icon name="alert" />
              <span>
                Could not reach the TrustGate API: <code>{error}</code>. Retrying every 2 seconds.
              </span>
            </p>
          ) : (
            <div className="cases" aria-busy="true" aria-label="Loading incidents">
              <div className="skeleton case-skeleton" />
              <div className="skeleton case-skeleton" />
            </div>
          )
        ) : data.length === 0 ? (
          <p className="list-state">
            <Icon name="info" />
            <span>No incidents yet. One appears here when an agent alert starts an investigation.</span>
          </p>
        ) : (
          <ul className="cases">
            {data.map((inv) => (
              <li key={inv.id}>
                <Link href={`/investigations/${inv.id}`} className="case" style={{ "--team": TEAM[inv.domain] } as React.CSSProperties}>
                  <span className="case-head">
                    <span className="case-agent">{AGENT[inv.domain]}</span>
                    <StatusBadge status={inv.status} />
                  </span>
                  <span className="case-title">{title(inv)}</span>
                  <Strip inv={inv} />
                  <span className="case-foot">
                    <span>
                      {inv.runs_used}/{inv.budget_runs} runs
                    </span>
                    <span>{MODE_LABEL[inv.mode]}</span>
                    <span>{formatClock(inv.timestamps.alert)}</span>
                    <span className="case-go">
                      <Icon name="arrowRight" size={15} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
