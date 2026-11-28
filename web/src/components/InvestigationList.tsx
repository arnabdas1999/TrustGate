"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { MODE_LABEL, formatClock } from "@/lib/format";
import { useDemoMode, usePolling } from "@/lib/hooks";
import type { Investigation } from "@/lib/types";
import { LandingMovie } from "./LandingMovie";
import { Icon } from "./Icon";
import { StatusBadge } from "./StatusBadge";

const TEAM = { opspilot: "#f59e0b", vaultguard: "#14b8a6" } as const;
const AGENT = { opspilot: "OpsPilot", vaultguard: "VaultGuard" } as const;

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

/** Measured results, copied from bench/results.md and the README table (plain ddmin, n = 6).
 * Update these when the benchmark is regenerated; the page shows nothing that file does not. */
const PROOF = [
  { value: "6/6", label: "repairs verified" },
  { value: "1", label: "flag reverted per fix" },
  { value: "95%", label: "of the release kept" },
  { value: "11 s", label: "of your time" },
];

export function InvestigationList() {
  const { data, error } = usePolling(api.investigations, 2000);
  const demo = useDemoMode();

  const watch = data?.find((inv) => inv.status === "verified") ?? data?.[0];

  return (
    <div className="hangar-page">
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

      <LandingMovie watchHref={watch ? `/investigations/${watch.id}` : null} incidents={data ? data.length : null} />

      <section className="land-proof" aria-label="Measured results">
        <dl>
          {PROOF.map((s) => (
            <div key={s.label}>
              <dd className="num">{s.value}</dd>
              <dt>{s.label}</dt>
            </div>
          ))}
        </dl>
        <p className="land-source">
          Measured on six pre-registered incidents against a real Flagsmith test environment (n = 6): <code>bench/results.md</code>
        </p>
      </section>

      <section className="land-versus" aria-label="Rolling back everything compared with TrustGate">
        <div className="versus versus-all">
          <h2 className="eyebrow">Rollback</h2>
          <div className="versus-flags" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="vflag lost" />
            ))}
          </div>
          <p className="versus-big">
            <span className="num">5</span> flags reverted
          </p>
          <p className="versus-note">0% of the release kept</p>
        </div>
        <div className="versus versus-one">
          <h2 className="eyebrow">TrustGate</h2>
          <div className="versus-flags" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={`vflag ${i === 3 ? "fixed" : "kept"}`} />
            ))}
          </div>
          <p className="versus-big">
            <span className="num">1</span> flag, <span className="num">1</span> segment
          </p>
          <p className="versus-note">95% of the release kept</p>
        </div>
      </section>

      <section className="list" id="incidents" aria-label="Incidents">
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
