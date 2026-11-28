"""Investigation lifecycle: capture -> suspects -> search -> candidates -> proposal, then the
verifier after the approved write.

Status flow: CAPTURING -> SEARCHING -> VALIDATING -> PROPOSED -> (API: APPROVED/APPLIED)
-> VERIFIED, or FAILED with a code-built rollback proposal that needs its own approval.
Exits: NOT_REPRODUCIBLE, INCONCLUSIVE, STALE (-> reinvestigate). Timestamps go into
Investigation.timestamps: alert (API), first_suspect (search isolated the culprit), proposal,
approved (API), verified.

After a failed read-back the investigation stays FAILED: the rollback proposal (id
"<original>_rollback") gets VERIFIED or FAILED itself, and original_proposal_id() recovers the
repair's id from it.

Nothing here touches Flagsmith directly: reads and fingerprints go through the gate, and
writes only happen when the API sends a signed approval to the gate.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from agent.explain import explain
from agent.llm import LLM
from agent.ordering import MAX_TOKENS as ORDERING_MAX_TOKENS
from agent.ordering import order_suspects
from agent.triage import TriageError, triage
from contracts.models import (
    Domain,
    Identity,
    Investigation,
    InvestigationMode,
    InvestigationStatus,
    Proposal,
    ProposalState,
    RepairCandidate,
    RepairKind,
    WriteOp,
)
from orchestrator.proposals import (
    ProposalError,
    build_proposal,
    check_ops_match_validation,
    expectations,
    inverse_ops,
    ops_for_candidate,
    passing_candidates,
)
from orchestrator.repo import Repo
from orchestrator.search_port import SearchEngine, SearchOutcome, SearchUnavailable
from orchestrator.snapshots import (
    _typed_like,
    load_snapshot,
    release_diff,
    same_segment_rules,
    segments_document,
)
from verifier.readback import FlagSource, VerifyResult, VerifyStatus, verify
from verifier.structure import confirm_written

log = logging.getLogger("trustgate.orchestrator")
ROLLBACK_PREFIX = "Rollback of"
ROLLBACK_SUFFIX = "_rollback"


def is_rollback(proposal_id: str) -> bool:
    """By id, never by explanation text (an LLM-written explanation could start with anything)."""
    return proposal_id.endswith(ROLLBACK_SUFFIX)


def original_proposal_id(proposal_id: str) -> str:
    """The repair a rollback undoes (the id itself for a repair)."""
    return proposal_id.removesuffix(ROLLBACK_SUFFIX)


@dataclass(frozen=True)
class DomainConfig:
    project: str
    environment: str
    control_identity: Identity  # outside the repair's segment, for read-back


def _fallback_evidence_line(failures: int, runs: int, distinct: int | None = None) -> str:
    """Same wording as search.testing.evidence_line, for when search/ isn't importable."""
    if failures:
        return f"{failures} failures in {runs} runs"
    if distinct == 1 and runs > 1:
        return (f"0 failures in {runs} runs, all identical (the agent runs at temperature 0), "
                "so this is one behaviour observed, not a failure-rate estimate")
    line = (f"0 failures in {runs} runs. With 95% confidence the failure rate is below "
            f"about {3.0 / runs:.0%}")
    if distinct is not None:
        line += f" ({distinct} distinct behaviours)"
    return line


def _evidence_line() -> Callable[[int, int, int | None], str]:
    """search.testing.evidence_line when search/ is importable (lazily, like search_port)."""
    try:
        from search.testing import evidence_line  # noqa: PLC0415
    except Exception:  # noqa: BLE001 (search/ missing or broken: use the same wording here)
        return _fallback_evidence_line
    return evidence_line


def _evidence(candidate: RepairCandidate) -> str:
    """The rule of three only when the runs differed: identical runs at temperature 0 are one
    behaviour observed, not a failure-rate estimate."""
    v = candidate.validation
    if v is None or not v.runs:
        return "no validation runs"
    return _evidence_line()(v.failures, v.runs, v.distinct_behaviours)


def _join(names: Sequence[str]) -> str:
    """a / a and b / a, b and c"""
    names = list(names)
    if len(names) <= 1:
        return "".join(names)
    return f"{', '.join(names[:-1])} and {names[-1]}"


def _repair_sentence(inv: Investigation, cand: RepairCandidate, ops: Sequence[WriteOp]) -> str:
    """Written by code from structured results: which flags reproduce the failure, which of
    them the repair reverts, where, and which it keeps (no final full stop)."""
    culprits = sorted(c.flag for c in inv.culprit_set)
    if len(culprits) == 1:
        cause = f"{culprits[0]} changed in the release and reproduces the failure"
    else:
        cause = f"{_join(culprits)} together reproduce the failure"
    reverted = sorted(dict.fromkeys(op.feature for op in ops))
    kept = [f for f in culprits if f not in reverted]
    if cand.kind is RepairKind.GLOBAL:
        repair = f"the repair reverts every release change ({_join(reverted)}) for everyone"
    else:
        where = f" on {inv.segment}" if cand.kind is RepairKind.SEGMENT_OVERRIDE else \
            " for everyone"
        repair = f"the repair reverts {_join(reverted)}{where}"
        if kept:
            repair += f" and keeps {_join(kept)}"
    return f"{cause}; {repair}"


def _explain(inv: Investigation, cand: RepairCandidate, ops: Sequence[WriteOp]) -> str:
    """The code-written card text: which flags, what the repair reverts and keeps, evidence."""
    return f"{_repair_sentence(inv, cand, ops)}. Evidence: {_evidence(cand)}."


LLM_SUMMARY_LABEL = "Investigator's summary:"


def _card_text(llm_text: str, inv: Investigation, cand: RepairCandidate,
               ops: Sequence[WriteOp]) -> str:
    """The card leads with what code knows for certain: the cause, what the repair reverts and
    keeps, and the evidence line. The LLM's wording comes after, labelled, so a vague or wrong
    LLM sentence (e.g. naming one flag of an interaction pair) can never be the first thing an
    approver reads. The evidence line is left out when the LLM already quoted it verbatim."""
    text = llm_text.strip()
    if text and text[-1] not in ".!?":
        text += "."
    evidence = _evidence(cand)
    parts = [f"{_repair_sentence(inv, cand, ops)}."]
    if evidence not in text:
        parts.append(f"Evidence: {evidence}.")
    if text:
        parts.append(f"{LLM_SUMMARY_LABEL} {text}")
    return " ".join(parts)


class Orchestrator:
    def __init__(self, *, repo: Repo, gate: Any, search: SearchEngine,
                 configs: Mapping[Domain, DomainConfig],
                 flag_source: Callable[[str], FlagSource],
                 clock: Callable[[], datetime] = lambda: datetime.now(UTC),
                 sleep: Callable[[float], None] = time.sleep, verify_timeout_s: float = 60.0,
                 llm: LLM | None = None, llm_model: str = "", ordering_model: str = "",
                 ordering_llm: LLM | None = None, ordering_max_tokens: int = 0,
                 replay_segments: Callable[[], Mapping[str, Any] | None] | None = None,
                 health: Any = None):
        self.repo, self.gate, self.search = repo, gate, search
        self.configs, self.flag_source = configs, flag_source
        self.clock, self.sleep, self.verify_timeout_s = clock, sleep, verify_timeout_s
        # Optional: guided suspect ordering and the approver's explanation. Without it (or on
        # quota) the diff order and the code-written template are used.
        self.llm, self.llm_model = llm, llm_model
        # The guided ranking call may use a stronger model than the explanations (qwen3:8b
        # echoed the suspect order; qwen3:14b ranks). Empty: the same model as explanations.
        self.ordering_model = ordering_model or llm_model
        # Its own client too (e.g. thinking on for the ranking only, Deviation 3), with a token
        # budget that fits the thinking; defaults: the explanation client and MAX_TOKENS.
        self.ordering_llm = ordering_llm if ordering_llm is not None else llm
        self.ordering_max_tokens = ordering_max_tokens or ORDERING_MAX_TOKENS
        # The segment definitions the search replays against (the sandbox's copy). When set,
        # the triaged segment's live Flagsmith rules must match them, or the search would
        # validate a repair for a different set of identities than the write reaches.
        self.replay_segments = replay_segments
        # Optional Flagsmith Feature Health reporter (orchestrator.health.FeatureHealth): the
        # culprit is marked unhealthy when the search isolates it, healthy once the repair is
        # VERIFIED. None (the default, and the eval): nothing is sent.
        self.health = health

    def _health(self, inv: Investigation, status: str, title: str, text: str) -> None:
        if self.health is None or not inv.culprit_set:
            return
        try:
            self.health.report([c.flag for c in inv.culprit_set], status,
                               self.configs[inv.domain].environment, title, text)
        except Exception:  # noqa: BLE001 (a report never changes the investigation)
            log.warning("investigation %s: feature health report failed", inv.id)

    def _save(self, inv: Investigation, status: InvestigationStatus | None = None) -> None:
        if status is not None:
            inv.status = status
        self.repo.put_investigation(inv)

    # -- investigation -----------------------------------------------------------------------

    def run(self, investigation_id: str) -> None:
        inv = self.repo.get_investigation(investigation_id)
        if inv is None:
            raise KeyError(investigation_id)
        try:
            self._run(inv)
        except SearchUnavailable as exc:
            log.warning("investigation %s: %s", inv.id, exc)
            self._save(inv, InvestigationStatus.INCONCLUSIVE)
        except Exception:
            log.exception("investigation %s failed", inv.id)
            self._save(inv, InvestigationStatus.FAILED)

    def _run(self, inv: Investigation) -> None:
        incident = self.repo.get_incident(inv.incident_id)
        cfg = self.configs[inv.domain]
        self._save(inv, InvestigationStatus.CAPTURING)

        baseline = load_snapshot(incident.baseline_snapshot, self.gate)
        release = load_snapshot(incident.release_snapshot, self.gate)
        ordering = order_suspects(release_diff(baseline, release), incident.trace, inv.mode,
                                  self.ordering_llm, model=self.ordering_model,
                                  seed=incident.id, max_tokens=self.ordering_max_tokens)
        inv.suspects = ordering.suspects
        if inv.mode is InvestigationMode.GUIDED:  # WARNING so it shows in the api's logs
            log.warning("investigation %s: suspect order from %s (model %s)%s; shown %s, "
                        "ranked %s", inv.id, ordering.source, self.ordering_model or "-",
                        f": {ordering.note}" if ordering.note else "",
                        ordering.extra.get("shown"), [s.flag for s in ordering.suspects])
        elif ordering.note:
            log.info("investigation %s: %s", inv.id, ordering.note)
        view = self.gate.read("get_environment_document", {"environment": cfg.environment})
        try:
            inv.segment = triage(segments_document(view["view"]), incident.identity.traits)
        except TriageError as exc:
            log.warning("investigation %s: triage: %s", inv.id, exc)
            inv.segment = None
        mismatch = self._segment_mismatch(inv.segment, view["view"])
        if mismatch:
            log.warning("investigation %s: inconclusive: %s", inv.id, mismatch)
            return self._save(inv, InvestigationStatus.INCONCLUSIVE)
        self._save(inv, InvestigationStatus.SEARCHING)

        result = self.search.run(incident, inv.suspects, inv.mode)
        inv.steps, inv.culprit_set = result.steps, result.culprit_set
        inv.candidates = result.candidates
        inv.runs_used += result.runs_used
        inv.usd_used += result.usd_used
        if result.outcome is SearchOutcome.NOT_REPRODUCIBLE:
            return self._save(inv, InvestigationStatus.NOT_REPRODUCIBLE)
        if result.outcome is SearchOutcome.INCONCLUSIVE:
            return self._save(inv, InvestigationStatus.INCONCLUSIVE)
        if inv.culprit_set:  # time to first suspect = when the search isolated the culprit
            inv.timestamps.first_suspect = result.culprit_found_at or self.clock()
        self._save(inv, InvestigationStatus.VALIDATING)
        self._health(inv, "unhealthy", "TrustGate found the cause",
                     f"Replaying {inv.domain.value} in a sandbox isolated this flag change as the "
                     f"cause of incident {incident.id} (investigation {inv.id}). A "
                     "segment-scoped repair is being validated; nothing changes until a human "
                     "approves it.")

        for cand in passing_candidates(result.candidates):
            try:
                ops = ops_for_candidate(cand, inv.culprit_set, inv.suspects,
                                        segment=inv.segment, project=cfg.project,
                                        environment=cfg.environment)
                check_ops_match_validation(ops, cand, inv.suspects)
            except ProposalError as exc:  # no segment, or not what was validated: next one
                log.info("investigation %s: skipping %s: %s", inv.id, cand.kind, exc)
                continue
            worded = explain(culprit_set=inv.culprit_set, segment=inv.segment, chosen=cand,
                             options=result.candidates, llm=self.llm, model=self.llm_model,
                             fallback=_explain(inv, cand, ops))
            text = (_card_text(worded.text, inv, cand, ops) if worded.source == "llm"
                    else worded.text)
            served = self._served(inv, cfg)  # the pre-write state, read just before registering
            proposal, calls = build_proposal(inv.id, cand, ops, self.gate,
                                             environment=cfg.environment, explanation=text,
                                             now=self.clock(), sleep=self.sleep)
            self.repo.put_proposal(proposal)
            self.repo.put_calls(proposal.id, calls)
            if served is not None:
                self.repo.put_served(proposal.id, served)
            inv.proposal_id = proposal.id
            inv.timestamps.proposal = self.clock()
            return self._save(inv, InvestigationStatus.PROPOSED)
        self._save(inv, InvestigationStatus.INCONCLUSIVE)

    def _segment_mismatch(self, segment: str | None, view: dict[str, Any]) -> str | None:
        """A reason when the replay's copy of the triaged segment differs from Flagsmith's."""
        if self.replay_segments is None or not segment:
            return None
        replay = self.replay_segments()
        if replay is None:
            return None  # no sandbox copy (e.g. scripted search): nothing to compare
        ours = replay.get(segment)
        live = (view.get("segments") or {}).get(segment, {}).get("rules")
        if ours is None:
            return f"segment {segment} exists in Flagsmith but not in the sandbox"
        if live is None or not same_segment_rules(live, ours.get("rules") or []):
            return f"segment rules differ between Flagsmith and the sandbox ({segment})"
        return None

    def reinvestigate(self, investigation_id: str) -> None:
        """After STALE: Flagsmith changed since the proposal, so start over from the snapshots."""
        inv = self.repo.get_investigation(investigation_id)
        if inv is None or inv.status is not InvestigationStatus.STALE:
            raise ValueError("only a STALE investigation can be re-investigated")
        inv.proposal_id = None
        self.run(investigation_id)

    # -- after the approved write ------------------------------------------------------------

    def verify_after_write(self, investigation_id: str) -> VerifyStatus:
        """Runs after the gate has written. Never leaves the investigation in APPLIED: any
        failure (missing or wrong ser. key, gate 503, ...) ends in FAILED, and a failed repair
        gets a rollback proposal, built in its own try block."""
        inv = self.repo.get_investigation(investigation_id)
        if inv is None:
            raise KeyError(investigation_id)
        proposal = self.repo.get_proposal(inv.proposal_id or "")
        if proposal is None:
            log.error("verify %s: no proposal %r", inv.id, inv.proposal_id)
            self._save(inv, InvestigationStatus.FAILED)
            return VerifyStatus.FAILED
        rollback = is_rollback(proposal.id)
        try:
            result = self._read_back(inv, proposal)
            status, detail = result.status, result.detail
            proposal.readback = result.readbacks
        except Exception as exc:  # noqa: BLE001 (the write already happened: never stay APPLIED)
            log.exception("verify %s: read-back could not run", inv.id)
            status, detail = VerifyStatus.FAILED, f"read-back could not run: {type(exc).__name__}"

        if status is VerifyStatus.VERIFIED:
            proposal.state = ProposalState.VERIFIED
            self.repo.put_proposal(proposal)
            if rollback:  # the repair failed and is now undone: the investigation stays FAILED
                self._save(inv, InvestigationStatus.FAILED)
            else:
                inv.timestamps.verified = self.clock()
                self._save(inv, InvestigationStatus.VERIFIED)
                self._health(inv, "healthy", "TrustGate repair verified",
                             f"The approved repair (proposal {proposal.id}) is live: Flagsmith "
                             "serves it to the affected identities and leaves the rest of the "
                             "release in place.")
            return status

        if proposal.state is ProposalState.APPLIED:
            proposal.state = ProposalState.FAILED
        self.repo.put_proposal(proposal)
        if not rollback:
            try:
                self._propose_rollback(inv, proposal, detail)
            except Exception:  # noqa: BLE001 (e.g. gate 503): FAILED still shows, no rollback card
                log.exception("verify %s: could not propose a rollback", inv.id)
        self._save(inv, InvestigationStatus.FAILED)
        return status

    def _served(self, inv: Investigation, cfg: DomainConfig) -> dict[str, Any] | None:
        """What the target environment serves now, per flag (environment defaults, from the
        gate's environment document), typed like the release diff so "12" comes back as 12.
        None if the gate can't be read."""
        try:
            view = self.gate.read("get_environment_document", {"environment": cfg.environment})
            features = view["view"]["features"]
        except Exception:  # noqa: BLE001 (callers fall back; never block a proposal on it)
            log.warning("investigation %s: could not read %s's served values", inv.id,
                        cfg.environment, exc_info=True)
            return None
        like = {c.flag: c.old if c.old is not None else c.new for c in inv.suspects}
        return {name: _typed_like(state.get("value"), like.get(name))
                for name, state in features.items()}

    def _pre_write(self, inv: Investigation, proposal: Proposal,
                   cfg: DomainConfig) -> dict[str, Any]:
        """The values the environment served before `proposal` was written: the recorded
        pre-write state, else a fresh read (segment overrides leave defaults untouched), else
        the release diff (correct only where the release is live, as before)."""
        release = {c.flag: c.new for c in inv.suspects}
        served = self.repo.get_served(proposal.id)
        if served is None:
            log.warning("verify %s: no recorded pre-write state for %s; reading it now",
                        inv.id, proposal.id)
            served = self._served(inv, cfg)
        return {**release, **(served or {})}

    def _read_back(self, inv: Investigation, proposal: Proposal) -> Any:
        incident = self.repo.get_incident(inv.incident_id)
        cfg = self.configs[inv.domain]
        # Outside the segment an identity must get what the environment served before the
        # write (on Prod the release, on a bench environment the baseline), never assumed.
        expected = expectations(proposal.candidate.ops, incident.identity, cfg.control_identity,
                                self._pre_write(inv, proposal, cfg))
        served = verify(expected, self.flag_source(cfg.environment),
                        timeout_s=self.verify_timeout_s, sleep=self.sleep)
        # Served values alone can't tell a landed override from no write when the repair
        # value is what the identity got anyway (bench): confirm the write in the document.
        written = confirm_written(
            proposal.candidate.ops,
            lambda: self.gate.read("get_environment_document",
                                   {"environment": cfg.environment})["view"],
            timeout_s=self.verify_timeout_s, sleep=self.sleep)
        if served.status is VerifyStatus.VERIFIED and written.status is VerifyStatus.VERIFIED:
            return served
        status = served.status if served.status is not VerifyStatus.VERIFIED else written.status
        detail = "; ".join(d for d in (served.detail, written.detail) if d)
        return VerifyResult(status, served.readbacks, served.elapsed_s, detail)

    def _propose_rollback(self, inv: Investigation, failed: Proposal, why: str) -> None:
        cfg = self.configs[inv.domain]
        # Undo puts back what was served before the failed write, not the release value.
        ops = inverse_ops(failed.candidate.ops, self._pre_write(inv, failed, cfg))
        explanation = (f"{ROLLBACK_PREFIX} {failed.id}: read-back did not confirm the repair "
                       f"({why or 'no detail'}). This undoes it; it needs its own approval.")
        served = self._served(inv, cfg)  # the state the rollback will be written over
        rollback, calls = build_proposal(inv.id, failed.candidate, ops, self.gate,
                                         environment=cfg.environment, explanation=explanation,
                                         now=self.clock(), sleep=self.sleep,
                                         proposal_id=failed.id + ROLLBACK_SUFFIX)
        self.repo.put_proposal(rollback)
        self.repo.put_calls(rollback.id, calls)
        if served is not None:
            self.repo.put_served(rollback.id, served)
        inv.proposal_id = rollback.id  # the UI shows the card to approve; the id names the repair
