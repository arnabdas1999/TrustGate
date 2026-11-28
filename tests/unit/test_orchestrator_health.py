"""Feature Health: opt-in reports to Flagsmith that never touch the investigation's outcome."""
from __future__ import annotations

import httpx
import pytest

from contracts.models import InvestigationStatus
from orchestrator.health import FeatureHealth, health_event, health_from_env
from tests.unit.test_orchestrator_lifecycle import _applied, _land, setup  # noqa: F401

URL = "https://api.flagsmith.example/feature-health/webhook/secret-token"


class Resp:
    def __init__(self, code):
        self.status_code = code


class Recorder:
    def __init__(self, code=202, exc=None):
        self.calls, self.code, self.exc = [], code, exc

    def __call__(self, url, *, json, timeout):
        self.calls.append((url, json, timeout))
        if self.exc:
            raise self.exc
        return Resp(self.code)


def test_event_matches_flagsmiths_webhook_schema():
    assert health_event("agent_prompt_version", "unhealthy", "bench-1", "T", "why") == {
        "feature": "agent_prompt_version", "status": "unhealthy", "environment": "bench-1",
        "reason": {"text_blocks": [{"title": "T", "text": "why"}], "url_blocks": []}}
    with pytest.raises(ValueError):
        health_event("f", "sick", "bench-1", "T", "x")


def test_one_event_per_feature():
    post = Recorder()
    assert FeatureHealth(URL, post).report(["a", "b"], "unhealthy", "bench-1", "T", "x") == 2
    assert [c[1]["feature"] for c in post.calls] == ["a", "b"]
    assert all(c[0] == URL and c[2] == 5.0 for c in post.calls)


def test_failures_are_logged_without_the_url_and_never_raise(caplog):
    for post in (Recorder(code=500), Recorder(exc=httpx.ConnectTimeout("boom"))):
        assert FeatureHealth(URL, post).report(["a"], "healthy", "bench-1", "T", "x") == 0
    assert "secret-token" not in caplog.text and "refused: HTTP 500" in caplog.text
    assert "ConnectTimeout" in caplog.text


def test_off_unless_the_url_is_set():
    assert health_from_env({}) is None
    assert health_from_env({"FEATURE_HEALTH_WEBHOOK_URL": "  "}) is None
    assert isinstance(health_from_env({"FEATURE_HEALTH_WEBHOOK_URL": URL}), FeatureHealth)


class FakeHealth:
    def __init__(self, exc=None):
        self.events, self.exc = [], exc

    def report(self, features, status, environment, title, text):
        if self.exc:
            raise self.exc
        self.events.append((list(features), status, environment))
        return len(features)


def _with_health(make, health):
    orch = make()
    orch.health = health
    return orch


def test_culprit_unhealthy_at_search_then_healthy_at_verified(setup):  # noqa: F811
    repo, gate, _, make = setup
    health = FakeHealth()
    orch = _with_health(make, health)
    orch.run("inv_1")
    assert health.events == [(["agent_prompt_version"], "unhealthy", "Development")]
    _land(gate, _applied(repo))
    orch.verify_after_write("inv_1")
    assert repo.get_investigation("inv_1").status is InvestigationStatus.VERIFIED
    assert health.events[-1] == (["agent_prompt_version"], "healthy", "Development")


def test_a_broken_reporter_does_not_change_the_outcome(setup):  # noqa: F811
    repo, gate, _, make = setup
    orch = _with_health(make, FakeHealth(exc=RuntimeError("down")))
    orch.run("inv_1")
    assert repo.get_investigation("inv_1").status is InvestigationStatus.PROPOSED
    _land(gate, _applied(repo))
    orch.verify_after_write("inv_1")
    assert repo.get_investigation("inv_1").status is InvestigationStatus.VERIFIED


def test_no_report_without_a_culprit(setup):  # noqa: F811
    from tests.unit.test_orchestrator_lifecycle import ScriptedSearch
    repo, _, _, make = setup
    health = FakeHealth()
    orch = make(ScriptedSearch(["agent_temperature"]))
    orch.health = health
    orch.run("inv_1")
    assert health.events == []
