"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { castColor } from "@/lib/cast";
import { KIND_LABEL, formatValue, percent } from "@/lib/format";
import { useActiveTime, useDemoMode, useNow, usePolling, useReducedMotion } from "@/lib/hooks";
import type { Investigation, InvestigationView, Proposal, TestResult } from "@/lib/types";
import type { Suspect, SuspectState } from "./arena/Lineup";
import type { Mood } from "./arena/Robot";
import { ApprovePanel } from "./ApprovePanel";
import { EvidenceDrawer } from "./EvidenceDrawer";
import { SearchLattice, suspectsLeft } from "./SearchLattice";
import { Icon } from "./Icon";
import { StatusBadge } from "./StatusBadge";
import { StatusBanner } from "./StatusBanner";
import { Timeline } from "./Timeline";

// WebGL only exists in the browser: the scene is client-only and loads after the page.
const Lineup = dynamic(() => import("./arena/Lineup"), {
  ssr: false,
  loading: () => <div className="arena arena-loading" aria-hidden />,
});

/** The agents' marks are neutral: amber and green are state colours here. */
export const TEAM = { opspilot: "#9db4e8", vaultguard: "#d3dbee" } as const;
export const AGENT = { opspilot: "OpsPilot", vaultguard: "VaultGuard" } as const;

type Tab = "finding" | "search" | "fix";

const RUNNING = new Set<Investigation["status"]>(["capturing", "reproducing", "searching"]);

const PHASE: Record<TestResult["phase"], string> = {
  reproduce: "Reproduce",
  search: "Search",
  escalate: "More runs",
  confirm: "Confirm",
  validate: "Validate repair",
  post_write: "After write",
};

/**
 * What the line-up shows, from the investigation itself: who is under the scan light (the
 * replay on show, or the one picked in the lattice), who the replays have ruled out, and what
 * has become of the culprit.
 */
function cast(
  inv: Investigation,
  proposal: Proposal | null,
  shown: number,
  selected: number | null,
  watching: boolean,
  rollback: boolean,
): { states: SuspectState[]; at: number | null; front: boolean; mood: Mood; tag: string; working: boolean; alarm: boolean } {
  const steps = inv.steps;
  const done = shown >= steps.length;
  const left = suspectsLeft(inv.suspects, steps.slice(0, shown));
  const culprits = new Set(done ? inv.culprit_set.map((c) => c.flag) : []);
  const found = culprits.size > 0;
  const verified = proposal?.state === "verified";
  const step = selected !== null ? steps[selected] : watching && shown > 0 ? steps[shown - 1] : null;
  const applied = new Set(step?.phase === "validate" || step?.phase === "post_write" ? [] : step?.changes.map((c) => c.flag));

  const touched = new Set(proposal?.candidate.ops.map((o) => o.feature));

  const states = inv.suspects.map((s): SuspectState => {
    if (selected !== null && applied.has(s.flag)) return "scanning";
    if (culprits.has(s.flag)) {
      // a two-flag cause can be fixed by reverting one of the pair: only that one gets the cell
      if (touched.size > 0 && !touched.has(s.flag)) return verified ? "kept" : "culprit";
      // a rollback proposal means the repair was written and not served: no gate over a fix here
      if (rollback) return "culprit";
      if (verified) return "fixed";
      if (proposal?.state === "approved" || proposal?.state === "applied") return "writing";
      return proposal?.state === "proposed" ? "contained" : "culprit";
    }
    if (applied.has(s.flag) && left.has(s.flag)) return "scanning";
    if (found) return verified ? "kept" : "cleared";
    return left.has(s.flag) ? "changed" : "cleared";
  });

  const lit = states.flatMap((st, i) => (st === "scanning" ? [i] : []));
  const marked = states.flatMap((st, i) => (st === "culprit" || st === "contained" || st === "writing" || st === "fixed" ? [i] : []));
  const spot = lit.length > 0 ? lit : marked;
  const middle = (inv.suspects.length - 1) / 2;
  const mean = spot.length > 0 ? spot.reduce((sum, i) => sum + i, 0) / spot.length : null;
  // While it replays it stands behind whoever is lit. At rest it stands one place from the
  // marked suspect, on the side towards the middle of the row. With nobody lit
  // or marked it has no place of its own (null): the page keeps it where it last stood.
  const beside = lit.length === 0 && marked.length > 0;
  const at = mean === null ? null : beside ? mean + (mean > middle ? -1 : 1) : mean;
  // it comes to the front only where that place is empty: in front of a suspect it would hide it
  const front = beside && at !== null && (at < 0 || at > inv.suspects.length - 1);

  const alarm = watching && step?.phase === "reproduce" && step.outcome === "FAIL";
  if (!done || RUNNING.has(inv.status))
    return { states, at, front, mood: "search", tag: done ? "TrustGate · replaying" : "TrustGate · replaying a recorded run", working: true, alarm };
  if (inv.status === "validating") return { states, at, front, mood: "search", tag: "TrustGate · testing the fix", working: true, alarm };
  switch (proposal?.state) {
    case "proposed":
      return { states, at, front, mood: "alert", tag: rollback ? "TrustGate · rollback waiting for you" : "TrustGate · waiting for you", working: false, alarm };
    case "approved":
    case "applied":
      return { states, at, front, mood: "idle", tag: "Gate · writing the change", working: true, alarm };
    case "verified":
      return { states, at, front, mood: "happy", tag: "Flagsmith · serving the fix", working: true, alarm };
    case "failed":
      return { states, at, front, mood: "sad", tag: "Read-back did not confirm", working: false, alarm };
    default:
      return { states, at, front, mood: found ? "idle" : "sad", tag: found ? "TrustGate · nothing written" : "TrustGate · no culprit isolated", working: false, alarm };
  }
}

function headline(inv: Investigation, proposal: Proposal | null) {
  const agent = AGENT[inv.domain];
  const culprit = inv.culprit_set[0];
  const ops = proposal?.candidate.ops ?? [];
  if (proposal?.state === "verified" && ops.length === 1)
    return (
      <span className="fixed-line">
        Fixed: <code>{ops[0].feature}</code> → {formatValue(ops[0].value)} {ops[0].segment ? `for ${ops[0].segment}` : "for everyone"}
      </span>
    );
  if (proposal?.state === "verified") return <span className="fixed-line">Fixed: {ops.length} flags back to baseline</span>;
  if (culprit && inv.culprit_set.length === 1)
    return (
      <>
        <code>{culprit.flag}</code> broke {agent}
      </>
    );
  if (inv.culprit_set.length > 1) return <>{inv.culprit_set.length} flag changes together broke {agent}</>;
  if (["capturing", "reproducing", "searching", "validating"].includes(inv.status))
    return <>Looking for the flag change that broke {agent}</>;
  return <>{agent} incident</>;
}

/** The evidence lines. While the search is being replayed, a line appears once the replay that
 * produced it is on show, so the panel fills in as the story goes. */
function checks(inv: Investigation, proposal: Proposal | null, shown: number, rollback: boolean): string[] {
  const out: string[] = [];
  const done = shown >= inv.steps.length;
  const reproAt = inv.steps.findIndex((s) => s.phase === "reproduce" && s.outcome === "FAIL");
  const repro = inv.steps[reproAt];
  if (repro && shown > reproAt) out.push(`Reproduced: ${repro.failures} of ${repro.runs} runs failed`);
  const confirmAt = inv.steps.findIndex((s) => s.phase === "confirm" && s.outcome === "FAIL");
  const confirm = inv.steps[confirmAt];
  if (confirm && inv.culprit_set.length && shown > confirmAt)
    out.push(`Alone, ${inv.culprit_set.map((c) => c.flag).join(" + ")} fails ${confirm.failures} of ${confirm.runs}`);
  if (!done || rollback) return out;
  const c = proposal?.candidate;
  if (c?.validation) out.push(`With the fix: ${c.validation.failures} of ${c.validation.runs} runs failed`);
  if (c && c.heldout_passes !== null && c.heldout_runs !== null)
    out.push(`${c.heldout_passes} of ${c.heldout_runs} other cases still pass`);
  if (c?.cost_kept !== null && c?.cost_kept !== undefined) out.push(`Keeps ${percent(c.cost_kept)} of the release's saving`);
  return out;
}

/** What the replay is doing right now, as the story panel's headline. */
function narration(inv: Investigation, shown: number): string {
  if (shown === 0) return `${inv.suspects.length} flags changed in this release`;
  const step = inv.steps[shown - 1];
  const left = suspectsLeft(inv.suspects, inv.steps.slice(0, shown)).size;
  switch (step.phase) {
    case "reproduce":
      return step.changes.length > 0
        ? `With the release, ${step.failures} of ${step.runs} runs fail`
        : `Without it, ${step.runs - step.failures} of ${step.runs} runs pass`;
    case "confirm":
      return "Confirming the suspect on its own";
    case "validate":
    case "post_write":
      return "Testing the fix in the sandbox";
    default:
      return left === 1 ? "One suspect left" : `${left} suspects left`;
  }
}

const INTRO_KEY = "trustgate.intro.";

/** The walkthrough plays by itself the first time an investigation is opened in this tab. */
function introPending(id: string): boolean {
  try {
    return sessionStorage.getItem(INTRO_KEY + id) === null;
  } catch {
    return false;
  }
}

/** How long the page stays on "the gate is writing" after an approval, even when the answer
 * (verified) is already back: long enough to see the gate open. */
const GATE_BEAT_MS = 1600;

function Hud({ view, refresh }: { view: InvestigationView; refresh: () => void }) {
  const { investigation: served, proposal: servedProposal, calls, rollback_of, active_ms } = view;
  // During the gate beat the page shows the approval as still being written.
  const [gateFor, setGateFor] = useState<string | null>(null);
  const gateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (gateTimer.current && clearTimeout(gateTimer.current)), []);
  const beat = servedProposal !== null && gateFor === servedProposal.id && (servedProposal.state === "proposed" || servedProposal.state === "verified");
  const proposal = useMemo(() => (beat && servedProposal ? { ...servedProposal, state: "approved" as const } : servedProposal), [beat, servedProposal]);
  const inv = useMemo(() => (beat ? { ...served, status: "approved" as const } : served), [beat, served]);
  const { data: audit } = usePolling(api.audit, 2000);
  const reduced = useReducedMotion();
  const demo = useDemoMode();
  const [selected, setSelected] = useState<number | null>(null);
  const [drawer, setDrawer] = useState(false);
  const evidenceBtn = useRef<HTMLButtonElement>(null);
  const closeDrawer = useCallback(() => {
    setDrawer(false);
    evidenceBtn.current?.focus(); // focus goes back to where it came from
  }, []);

  // The scrubber: null follows the investigation (every replay on show); a number shows that many.
  // A finished investigation opens by replaying its search once: nothing is hidden or blocked
  // meanwhile, and Skip (or the scrubber) ends it. Not under reduced motion, not while it runs.
  const [intro] = useState(() => !reduced && !RUNNING.has(inv.status) && inv.steps.length > 1 && introPending(inv.id));
  const [cursor, setCursor] = useState<number | null>(intro ? 0 : null);
  const [playing, setPlaying] = useState(intro);
  // the first-open replay holds the search panel, so its last frame stays up when it ends
  const [picked, setPicked] = useState<Tab | null>(intro ? "search" : null);
  const [ready, setReady] = useState(false);
  const total = inv.steps.length;

  // the replay waits for the scene: if the canvas never draws, it starts anyway after a while
  useEffect(() => {
    const fallback = setTimeout(() => setReady(true), 8000);
    return () => clearTimeout(fallback);
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(INTRO_KEY + inv.id, "1");
    } catch {
      // private mode: the walkthrough just plays again next time
    }
  }, [inv.id]);
  const shown = cursor === null ? total : Math.min(cursor, total);
  const replaying = shown < total;
  const live = RUNNING.has(inv.status);

  useEffect(() => {
    if (!playing || !ready) return;
    const timer = setInterval(() => {
      setCursor((c) => {
        const next = (c ?? 0) + 1;
        if (next >= total) {
          setPlaying(false);
          return null;
        }
        return next;
      });
    }, 780);
    return () => clearInterval(timer);
  }, [playing, ready, total]);

  const play = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    setSelected(null);
    setPicked("search"); // the replay is watched in the search panel, and stays there when it ends
    setCursor((c) => (c === null || c >= total ? 0 : c));
    setPlaying(true);
  }, [playing, total]);

  // One panel at a time. Until the reader picks one, the page chooses: the search while it is
  // being replayed, the fix while it waits for an approval, otherwise the finding.
  const waiting = proposal?.state === "proposed";
  const tab: Tab = picked ?? (replaying || live ? "search" : waiting ? "fix" : "finding");
  const tabs: { id: Tab; label: string; flag?: boolean }[] = [
    { id: "finding", label: "What broke" },
    { id: "search", label: "How we know" },
    ...(proposal ? [{ id: "fix" as const, label: rollback_of ? "The rollback" : proposal.state === "verified" ? "Fixed" : "The fix", flag: waiting }] : []),
  ];
  const stepTab = (dir: number) => {
    const at = tabs.findIndex((t) => t.id === tab);
    const next = tabs[(at + dir + tabs.length) % tabs.length].id;
    setPicked(next);
    // focus follows the selection (the old tab leaves the tab order)
    requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
  };

  const scrub = useCallback(
    (n: number) => {
      setPlaying(false);
      setSelected(null);
      setCursor(n >= total ? null : n);
    },
    [total],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || drawer) return;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      // Space on a focused button or link is that control's own key, except on a tab or in the
      // search panel, where it plays the replay like anywhere else
      const control = el && (el.tagName === "BUTTON" || el.tagName === "A");
      const inSearch = el?.closest(".dock-tabs, .lattice") != null;
      if (e.key === "e" || e.key === "E") setDrawer(true);
      else if (e.key === " " && !live && (!control || inSearch)) {
        e.preventDefault();
        play();
      } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !live) {
        setPicked("search");
        scrub(e.key === "ArrowRight" ? Math.min(total, shown + 1) : Math.max(0, shown - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, live, play, scrub, shown, total]);

  const culpritFlags = useMemo(() => new Set(inv.culprit_set.map((c) => c.flag)), [inv.culprit_set]);
  const suspects: Suspect[] = useMemo(
    () => inv.suspects.map((f, i) => ({ name: f.flag, color: castColor(i) })),
    [inv.suspects],
  );
  const candidate = proposal?.candidate ?? null;
  const scene = cast(inv, proposal, shown, selected, replaying || live, rollback_of !== null);
  // where the investigator last stood: it stays there when a replay lights nobody
  const [stand, setStand] = useState((inv.suspects.length - 1) / 2);
  if (scene.at !== null && scene.at !== stand) setStand(scene.at);
  // an approval window that has passed: there is nothing left to open
  const now = useNow();
  const lapsed = proposal ? proposal.state === "expired" || (proposal.state === "proposed" && now > 0 && new Date(proposal.expires_at).getTime() <= now) : false;
  // on a failed path the evidence is listed without success marks
  const sober = rollback_of !== null || inv.status === "failed";
  // the proof an approver needs, in two lines, taken from the same checks the finding lists
  const proof = rollback_of
    ? []
    : [
        ...(inv.culprit_set.length ? [`Culprit: ${inv.culprit_set.map((c) => c.flag).join(" + ")}`] : []),
        ...(candidate?.validation
          ? [
              `With the fix, ${candidate.validation.failures} of ${candidate.validation.runs} runs failed` +
                (candidate.heldout_passes !== null && candidate.heldout_runs !== null ? `; ${candidate.heldout_passes} of ${candidate.heldout_runs} other cases still pass` : ""),
            ]
          : []),
      ];
  const approved = () => {
    if (!servedProposal) return;
    setPicked("fix"); // the result lands where the button was
    document.querySelector(".dock")?.scrollTo({ top: 0 }); // and at the top of the panel
    setGateFor(servedProposal.id);
    if (gateTimer.current) clearTimeout(gateTimer.current);
    gateTimer.current = setTimeout(() => setGateFor(null), GATE_BEAT_MS);
  };
  const op = proposal?.candidate.ops[0];
  const step = selected !== null ? inv.steps[selected] : null;
  const facts = checks(inv, proposal, shown, rollback_of !== null);
  const ops = candidate?.ops ?? [];

  return (
    <div className={`stage-page${replaying ? " is-replaying" : ""}`}>
      <Lineup
        suspects={suspects}
        states={scene.states}
        inspectorAt={scene.at ?? stand}
        inspectorFront={scene.front}
        inspectorMood={scene.mood}
        inspectorTag={scene.tag}
        inspectorWorking={scene.working}
        alarm={scene.alarm}
        focus={null}
        fixNote={op ? (op.segment ? `fix: ${op.segment} only` : "fix: for everyone") : undefined}
        culpritNote={rollback_of ? "fix not served" : undefined}
        hud
        onReady={() => setReady(true)}
        motion={!reduced}
      />

      <div className="hud-top">
        <Link href="/" className="hud-back">
          <Icon name="arrowLeft" size={14} />
          Inbox
        </Link>
        <div className="hud-title">
          <span className="hud-agent" style={{ "--team": TEAM[inv.domain] } as React.CSSProperties}>
            {AGENT[inv.domain]}
          </span>
        </div>
        <StatusBadge status={inv.status} />
        {demo && <span className="demo-chip">{inv.incident_id.endsWith("-export") ? "Recorded run" : "Demo data"}</span>}
        {replaying && (
          <button type="button" className="replay-chip" onClick={() => scrub(total)}>
            Replaying the recorded run
            <b>Skip</b>
          </button>
        )}
        <span className="hud-space" />
        <button ref={evidenceBtn} className="hud-btn" onClick={() => setDrawer(true)} aria-haspopup="dialog">
          <Icon name="chevron" size={14} />
          Evidence
        </button>
      </div>

      {step && (
        <div className="hud-card step-card" role="status">
          <div className="step-head">
            <strong>{PHASE[step.phase]}</strong>
            <span className={`outcome outcome-${step.outcome}`}>{step.outcome.toLowerCase()}</span>
          </div>
          <p className="num">
            {step.failures} of {step.runs} runs failed
          </p>
          <p className="step-flags">
            {step.changes.length === 0
              ? "Baseline: none of the release changes applied"
              : step.changes.map((c) => (
                  <code key={c.flag} className={culpritFlags.has(c.flag) ? "culprit" : undefined}>
                    {c.flag}
                  </code>
                ))}
          </p>
        </div>
      )}

      <div className={`dock${waiting && tab === "fix" ? " dock-asking" : ""}`}>
        <div
          className="dock-tabs"
          role="tablist"
          aria-label="Investigation"
          onKeyDown={(e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.stopPropagation(); // here the arrows move between tabs, not through the replay
            stepTab(e.key === "ArrowRight" ? 1 : -1);
          }}
        >
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-controls="dock-panel"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              className={tab === t.id ? "on" : undefined}
              onClick={() => setPicked(t.id)}
            >
              {t.label}
              {t.flag && <span className="needs">needs you</span>}
            </button>
          ))}
        </div>

        <div id="dock-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === "finding" && (
      <section className="hud-card story" aria-label="What happened">
        {/* the key restarts the entrance each time the line changes, so the story reads as beats */}
        <h1 key={replaying ? `step-${shown}` : "finding"} className={`story-headline${replaying ? " telling" : " landed"}`}>
          {replaying ? narration(inv, shown) : headline(inv, proposal)}
        </h1>
        {!replaying && op && rollback_of && (
          <p className="story-fix">
            <span className="scope scope-everyone">Rollback</span>
            <span className="story-scope">
              removes the override for <b>{op.segment ?? "everyone"}</b>
            </span>
          </p>
        )}
        {!replaying && op && candidate && !rollback_of && proposal?.state !== "verified" && (
          <p className="story-fix">
            <span className={`scope scope-${op.segment ? "segment" : "everyone"}`}>{KIND_LABEL[candidate.kind]}</span>
            <span className="story-scope">{op.segment ? <><b>{op.segment}</b> only</> : <>for <b>everyone</b></>}</span>
            {ops.length === 1 ? (
              <span className="story-change">
                <code>{op.feature}</code> → <strong>{formatValue(op.value)}</strong>
              </span>
            ) : (
              <span className="story-change">{ops.length} flags back to baseline</span>
            )}
          </p>
        )}
        {!replaying && (
          <StatusBanner
            status={inv.status}
            hasRollback={rollback_of !== null}
            action={rollback_of !== null && proposal && !lapsed ? { label: "Open the rollback", onClick: () => setPicked("fix") } : undefined}
          />
        )}
        {facts.length > 0 && (
          <>
            <h2 className="eyebrow">
              Evidence <span>replays graded by code</span>
            </h2>
            <ul className="facts">
              {facts.map((f) => (
                <li key={f}>
                  {sober ? <span className="fact-dot" aria-hidden /> : <Icon name="check" size={14} />}
                  {f}
                </li>
              ))}
            </ul>
          </>
        )}
        {!replaying && inv.culprit_set.length > 0 && !rollback_of && (
          <p className="health-note">
            <b>Feature Health.</b> If it is switched on, Flagsmith shows{" "}
            {inv.culprit_set.map((c) => c.flag).join(" and ")} as unhealthy from the moment the search isolated it
            {proposal?.state === "verified" ? ", and healthy again now that the fix is verified" : ", until a fix is verified"}. This page
            is not told whether it is on.
          </p>
        )}
        {!replaying && <Timeline timestamps={inv.timestamps} />}
      </section>
        )}

      {tab === "search" && inv.suspects.length > 0 && (
        <SearchLattice
          investigation={inv}
          shown={shown}
          playing={playing}
          live={live}
          selected={selected}
          onSelect={setSelected}
          onScrub={scrub}
          onPlay={play}
        />
      )}

      {tab === "fix" && proposal && (
        <ApprovePanel
          investigation={inv}
          proposal={proposal}
          rollbackOf={rollback_of ?? null}
          onApproved={approved}
          proof={proof}
          calls={calls ?? []}
          audit={audit ?? []}
          onEvidence={() => setDrawer(true)}
          onChanged={refresh}
        />
      )}
        </div>
      </div>

      <p className="scene-hint" aria-hidden>
        {live ? "Drag to look around · E opens Evidence" : "Drag to look around · Space replays the search · ← → step it · E opens Evidence"}
      </p>

      <EvidenceDrawer
        open={drawer}
        onClose={closeDrawer}
        investigation={inv}
        proposal={proposal}
        calls={calls ?? []}
        audit={audit ?? []}
        activeMs={active_ms}
      />
    </div>
  );
}

export function InvestigationDetail() {
  const { id } = useParams<{ id: string }>();
  const loadView = useCallback(() => api.investigation(id), [id]);
  const { data: view, error, refresh } = usePolling(loadView, 1000);
  // a person's time counts while there is something left for them to do
  useActiveTime(view?.investigation.status === "verified" ? undefined : id);

  if (!view) {
    return (
      <div className="stage-page">
        <div className="arena arena-loading" aria-hidden />
        {error ? (
          <div className="hud-card state-card" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong>Could not load this investigation</strong>
              <p>{error}. Retrying every second.</p>
              <Link href="/">Back to the inbox</Link>
            </div>
          </div>
        ) : (
          <p className="hud-loading" role="status">
            <span className="spinner" aria-hidden />
            Loading the investigation…
          </p>
        )}
      </div>
    );
  }
  return <Hud view={view} refresh={() => void refresh()} />;
}
