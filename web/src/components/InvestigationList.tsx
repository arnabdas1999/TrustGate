"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { castColor } from "@/lib/cast";
import { useDemoMode, usePolling } from "@/lib/hooks";
import type { Investigation } from "@/lib/types";
import { HowItWorks } from "./HowItWorks";
import { LandingMovie } from "./LandingMovie";
import { Icon } from "./Icon";
import { StatusBadge } from "./StatusBadge";

const TEAM = { opspilot: "#9db4e8", vaultguard: "#d3dbee" } as const;
const AGENT = { opspilot: "OpsPilot", vaultguard: "VaultGuard" } as const;

const SEARCHING = ["capturing", "reproducing", "searching", "validating"];

function title(inv: Investigation) {
  const agent = AGENT[inv.domain];
  if (inv.status === "verified" && inv.culprit_set.length > 0)
    return (
      <span className="case-fixed">
        Fixed for {agent}:{" "}
        {inv.culprit_set.map((c, i) => (
          <span key={c.flag}>
            {i > 0 && " + "}
            <code>{c.flag}</code>
          </span>
        ))}
      </span>
    );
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

/** The release's flags as a row of small faces in their line-up colours: the culprit turns red
 * and steps out of the row, the cleared ones dim. */
function Faces({ inv }: { inv: Investigation }) {
  const culprits = new Set(inv.culprit_set.map((c) => c.flag));
  const found = culprits.size > 0;
  return (
    <span className="faces" aria-hidden>
      {inv.suspects.map((s, i) => (
        <span
          key={s.flag}
          className={`face${culprits.has(s.flag) ? (inv.status === "verified" ? " face-fixed" : " face-culprit") : found ? " face-cleared" : ""}`}
          style={{ "--c": castColor(i) } as React.CSSProperties}
          title={s.flag}
        />
      ))}
    </span>
  );
}

function verdict(inv: Investigation): string {
  const n = inv.suspects.length;
  const flags = `${n} ${n === 1 ? "flag" : "flags"} changed`;
  if (inv.culprit_set.length === 0) return SEARCHING.includes(inv.status) ? `${flags}, replaying` : flags;
  return inv.status === "verified" ? `${flags}, ${inv.culprit_set.length} fixed` : `${flags}, ${inv.culprit_set.length} to blame`;
}

/** Measured results, copied from bench/results.md and the README table (plain ddmin, n = 6).
 * Update these when the benchmark is regenerated; the page shows nothing that file does not. */
const PROOF = [
  { value: "6/6", label: "repairs verified" },
  { value: "1", label: "flag reverted per fix" },
  { value: "95%", label: "of the release's cost saving kept" },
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
        <span className="chip">Nothing changes in Flagsmith until a person approves</span>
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
                  <Faces inv={inv} />
                  <span className="case-title">{title(inv)}</span>
                  <span className="case-foot">
                    <span>{verdict(inv)}</span>
                    <span className="case-go">
                      Open
                      <Icon name="arrowRight" size={15} />
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <a className="how-cue" href="#how">
        <span>Not sure what you are looking at?</span>
        <b>See how it works</b>
        <i aria-hidden>↓</i>
      </a>

      <div id="how">
        <HowItWorks />
      </div>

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
          <p className="versus-note">0% of the release&apos;s cost saving kept</p>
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
          <p className="versus-note">95% of the release&apos;s cost saving kept</p>
        </div>
      </section>
    </div>
  );
}
