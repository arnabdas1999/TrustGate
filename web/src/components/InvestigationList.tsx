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
import { HeroFilm } from "./HeroFilm";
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

/** Measured results, copied from bench/results.md and the README table (plain ddmin, n = 6).
 * Update these when the benchmark is regenerated; the page shows nothing that file does not. */
const PROOF = [
  { value: "6 of 6", label: "repairs written to Flagsmith and verified", versus: "0 failed a fresh validation" },
  { value: "1", label: "flag reverted per fix", versus: "a full rollback reverts 4 to 5" },
  { value: "95%", label: "of the release's cost saving kept (median)", versus: "a full rollback keeps 0%" },
  { value: "11 s", label: "of a person's time per fix (median)", versus: "the search runs unattended, 11 to 14 min" },
];

export function InvestigationList() {
  const { data, error } = usePolling(api.investigations, 2000);
  const router = useRouter();
  const reduced = useReducedMotion();
  const demo = useDemoMode();

  const watch = data?.find((inv) => inv.status === "verified") ?? data?.[0];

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

      <section className="land-hero">
        <div className="land-copy">
          <h1>
            Five flags changed.
            <br />
            <em>One</em> broke your AI agent.
          </h1>
          <p>
            TrustGate replays the agent in a sandbox until one change is left, then proposes the smallest fix.
            Nothing is written to Flagsmith until you approve it.
          </p>
          <div className="land-actions">
            {watch ? (
              <Link href={`/investigations/${watch.id}`} className="btn btn-primary">
                <Icon name="play" size={13} />
                Watch a real investigation
              </Link>
            ) : (
              <a href="#incidents" className="btn btn-primary">
                See the incidents
              </a>
            )}
            <a href="#incidents" className="btn">
              Open incidents{data ? ` (${data.length})` : ""}
            </a>
          </div>
          <ol className="land-steps" aria-label="Three things to try">
            <li>
              <b>01</b> Watch a recorded run
            </li>
            <li>
              <b>02</b> Replay the search yourself
            </li>
            <li>
              <b>03</b> Approve the fix on demo data
            </li>
          </ol>
        </div>
        <HeroFilm />
      </section>

      <section className="land-proof" aria-label="Measured results">
        <dl>
          {PROOF.map((s) => (
            <div key={s.label}>
              <dd className="num">{s.value}</dd>
              <dt>{s.label}</dt>
              <p>{s.versus}</p>
            </div>
          ))}
        </dl>
        <p className="land-source">
          Six pre-registered incidents, run against a real Flagsmith test environment with plain delta debugging (n = 6).
          Full table and limits: <code>bench/results.md</code>.
        </p>
      </section>

      <section className="land-versus" aria-label="Rolling back everything compared with TrustGate">
        <div className="versus versus-all">
          <h2 className="eyebrow">Roll the release back</h2>
          <div className="versus-flags" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="vflag lost" />
            ))}
          </div>
          <p className="versus-big">
            <span className="num">5</span> flags reverted
          </p>
          <p className="versus-note">The cheaper model and the faster prompt go too. 0% of the release&apos;s saving is kept.</p>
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
          <p className="versus-note">Four changes stay live for everyone. The fifth is reverted only where it failed. 95% of the saving is kept.</p>
        </div>
      </section>

      <div className="hangar-stage" id="incidents">
        <Hangar items={items} onOpen={(id) => router.push(`/investigations/${id}`)} motion={!reduced} />
        <div className="hangar-copy">
          <h2>Pick an agent to open its incident</h2>
          <p>Each one stands for an investigation: searching, waiting for your approval, or verified.</p>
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
