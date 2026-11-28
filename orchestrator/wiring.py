"""Builds the orchestrator from the API process's environment and runs it off the request.

Investigations (search) and verification (polling up to 60 s) take far longer than an HTTP
request, so the API starts them in daemon threads and the UI polls the investigation.

Environment (API container, .env):
- GATE_URL (default http://localhost:8100)
- TRUSTGATE_PROJECT: the one Flagsmith project for both agents (default TrustGate);
  TRUSTGATE_PROJECT_OPSPILOT / TRUSTGATE_PROJECT_VAULTGUARD override it per domain
- TRUSTGATE_ENVIRONMENT_OPSPILOT (default "OpsPilot Prod") and TRUSTGATE_ENVIRONMENT_VAULTGUARD
  (default "VaultGuard Prod"): the environment each agent's repair is written to. The older
  single TRUSTGATE_ENVIRONMENT, when set, is the fallback for both
- FLAGSMITH_SERVER_KEY_<ENV>: a ser. key per environment, for the verifier's read-back
- TRUSTGATE_SEARCH: "scripted:<flag>,..." for the plumbing demo until search/ lands
- LLM_PROVIDER: ollama (OLLAMA_URL or LLM_BASE_URL, default http://localhost:11434; under
  docker compose http://host.docker.internal:11434; no key), groq or gemini (LLM_API_KEY), or
  openai (LLM_BASE_URL); see agent/llm.py. MODEL_CHEAP writes the investigator's
  explanations (e.g. qwen3:8b on Ollama, thinking off); the guided ranking call uses
  INVESTIGATOR_MODEL, default MODEL_FLAGSHIP, with thinking on (INVESTIGATOR_THINK=0 turns it
  off): see pre-registration Deviation 3. LLM_LIVE=0 switches the LLM off (diff order and
  template explanations)
- FEATURE_HEALTH_WEBHOOK_URL: optional, Flagsmith Feature Health (see orchestrator/health.py)
"""

from __future__ import annotations

import logging
import os
import re
import threading
from collections.abc import Callable, Mapping
from typing import Any

from agent.llm import investigator_model, llm_from_env
from agent.ordering import THINKING_MAX_TOKENS
from contracts.models import Domain, Identity
from orchestrator.gate_client import GateClient
from orchestrator.health import health_from_env
from orchestrator.lifecycle import DomainConfig, Orchestrator
from orchestrator.repo import DictRepo
from orchestrator.search_port import sandbox_segments, search_from_env
from verifier.readback import EdgeFlagSource, FlagSource

log = logging.getLogger("trustgate.orchestrator")

# Identities outside each domain's repair segment, used to prove a repair stayed narrow.
CONTROL_IDENTITIES = {
    Domain.OPSPILOT: Identity(identifier="staging-api", traits={"env": "staging", "tier": 2}),
    Domain.VAULTGUARD: Identity(identifier="small-known-vendor-wire",
                                traits={"amount_usd": 500, "new_vendor": False}),
}


class ConfigError(Exception):
    pass


def _env(env: Mapping[str, str] | None) -> Mapping[str, str]:
    return os.environ if env is None else env


def server_key_name(environment: str) -> str:
    return "FLAGSMITH_SERVER_KEY_" + re.sub(r"[^A-Z0-9]+", "_", environment.upper()).strip("_")


DEFAULT_PROJECT = "TrustGate"
DEFAULT_ENVIRONMENTS = {Domain.OPSPILOT: "OpsPilot Prod", Domain.VAULTGUARD: "VaultGuard Prod"}


def ranking_client(env: Mapping[str, str] | None = None) -> dict[str, Any]:
    """The guided ranking call's own LLM client: thinking ON by default (INVESTIGATOR_THINK=0
    turns it off), with THINKING_MAX_TOKENS. qwen3:14b echoed or reversed the shown order with
    thinking off and ranked with it on (dev case, Deviation 3). Explanations keep llm_from_env
    as configured (thinking off)."""
    e = _env(env)
    if e.get("INVESTIGATOR_THINK", "1").strip() == "0":
        return {}
    return {"ordering_llm": llm_from_env({**e, "LLM_THINK": "1"}),
            "ordering_max_tokens": THINKING_MAX_TOKENS}


def configs_from_env(env: Mapping[str, str] | None = None) -> dict[Domain, DomainConfig]:
    """One Flagsmith project, one environment per agent (Naman, Nov 26)."""
    e = _env(env)
    project = e.get("TRUSTGATE_PROJECT", "").strip() or DEFAULT_PROJECT
    fallback = e.get("TRUSTGATE_ENVIRONMENT", "").strip()
    configs = {}
    for domain in (Domain.OPSPILOT, Domain.VAULTGUARD):
        suffix = domain.value.upper()
        configs[domain] = DomainConfig(
            e.get(f"TRUSTGATE_PROJECT_{suffix}", "").strip() or project,
            e.get(f"TRUSTGATE_ENVIRONMENT_{suffix}", "").strip() or fallback
            or DEFAULT_ENVIRONMENTS[domain],
            CONTROL_IDENTITIES[domain])
    return configs


def flag_source_from_env(env: Mapping[str, str] | None = None) -> Callable[[str], FlagSource]:
    e = _env(env)

    def source(environment: str) -> FlagSource:
        key = e.get(server_key_name(environment), "")
        if not key:
            raise ConfigError(f"{server_key_name(environment)} is not set")
        return EdgeFlagSource(key)

    return source


_orchestrators: dict[int, Orchestrator] = {}
_lock = threading.Lock()


def orchestrator_for(store: Any, env: Mapping[str, str] | None = None) -> Orchestrator:
    """One orchestrator per API store, sharing its in-memory objects."""
    with _lock:
        if id(store) not in _orchestrators:
            e = _env(env)
            _orchestrators[id(store)] = Orchestrator(
                repo=DictRepo(store), gate=GateClient(e.get("GATE_URL", "http://localhost:8100")),
                search=search_from_env(e), configs=configs_from_env(e),
                flag_source=flag_source_from_env(e), llm=llm_from_env(e),
                llm_model=e.get("MODEL_CHEAP", ""),
                ordering_model=investigator_model(e), **ranking_client(e),
                replay_segments=(sandbox_segments
                                 if e.get("TRUSTGATE_SEARCH", "").strip() == "sandbox" else None),
                health=health_from_env(e))
        return _orchestrators[id(store)]


def run_in_background(work: Callable[[], Any], *, name: str) -> threading.Thread:
    def guarded() -> None:
        try:
            work()
        except Exception:
            log.exception("%s failed", name)

    thread = threading.Thread(target=guarded, name=name, daemon=True)
    thread.start()
    return thread


def start_in_background(store: Any, investigation_id: str) -> threading.Thread:
    orch = orchestrator_for(store)
    return run_in_background(lambda: orch.run(investigation_id),
                             name=f"investigate-{investigation_id}")


def verify_in_background(store: Any, investigation_id: str) -> threading.Thread:
    orch = orchestrator_for(store)
    return run_in_background(lambda: orch.verify_after_write(investigation_id),
                             name=f"verify-{investigation_id}")


def reinvestigate_in_background(store: Any, investigation_id: str) -> threading.Thread:
    """For the API's 409 (STALE) branch: start over from the snapshots."""
    orch = orchestrator_for(store)
    return run_in_background(lambda: orch.reinvestigate(investigation_id),
                             name=f"reinvestigate-{investigation_id}")
