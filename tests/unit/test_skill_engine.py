"""The TrustGate skill's engine, end to end: skills/trustgate/scripts/trustgate.py (diff, run)
and trustgate_apply.py (report, apply, regression, check).

Every test replays a tiny fake agent: a script written to tmp_path that reads the config, applies
a rule and prints a verdict. Flaky agents use a counter file, so they are deterministic.
"""

from __future__ import annotations

import importlib.util
import json
import shlex
import shutil
import signal
import subprocess
import sys
import textwrap
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "skills" / "trustgate" / "scripts"
ENGINE, APPLY = SCRIPTS / "trustgate.py", SCRIPTS / "trustgate_apply.py"


def load(path: Path):
    spec = importlib.util.spec_from_file_location(f"skill_{path.stem}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


tg, tg_apply = load(ENGINE), load(APPLY)

HEADER = """
import argparse, json, sys, time
from pathlib import Path
parser = argparse.ArgumentParser()
parser.add_argument("--config")
parser.add_argument("--case")
args = parser.parse_args()
config = json.loads(Path(args.config).read_text(encoding="utf-8"))
case = args.case
here = Path(__file__).parent

def count(name="count"):
    path = here / name
    n = int(path.read_text()) + 1 if path.exists() else 1
    path.write_text(str(n))
    return n

def say(verdict, **more):
    print("some log line")
    print(json.dumps(dict(verdict=verdict, **more)))
    sys.exit(0)
"""

BASELINE = {"a": 1, "b": 1, "c": 1, "d": 1, "e": 1}
RELEASE = {"a": 2, "b": 2, "c": 2, "d": 2, "e": 2}


class Lab:
    """A folder with a fake agent, its two configs and a way to run the CLI on them."""

    def __init__(self, folder: Path, capsys):
        self.folder, self.capsys = folder, capsys
        self.result_path = folder / "result.json"
        self.stdout = self.stderr = ""

    def write(self, name: str, data) -> Path:
        path = self.folder / name
        path.write_text(json.dumps(data), encoding="utf-8")
        return path

    def agent(self, body: str) -> str:
        script = self.folder / "replay.py"
        script.write_text(HEADER + textwrap.dedent(body), encoding="utf-8")
        parts = [shlex.quote(sys.executable), shlex.quote(str(script))]
        return " ".join([*parts, "--config {config} --case {case}"])

    def cli(self, command: str, *args) -> int:
        module = tg if command in ("diff", "run") else tg_apply
        code = module.main([command, *map(str, args)])
        captured = self.capsys.readouterr()
        self.stdout, self.stderr = captured.out, captured.err
        return code

    def run(self, body: str, *extra, baseline=None, release=None, heldout=None) -> int:
        good = self.write("good.json", BASELINE if baseline is None else baseline)
        bad = self.write("bad.json", RELEASE if release is None else release)
        args = ["--baseline", good, "--release", bad, "--replay", self.agent(body),
                "--out", self.result_path]
        if heldout is not None:
            args += ["--heldout", self.write("heldout.json", heldout)]
        return self.cli("run", *args, *extra)

    def report(self) -> str:
        assert self.cli("report", "--result", self.result_path) == 0
        return self.stdout

    @property
    def result(self) -> dict:
        return json.loads(self.result_path.read_text(encoding="utf-8"))

    def culprit(self) -> list[str]:
        return [c["key"] for c in self.result["culprit"]]


@pytest.fixture
def lab(tmp_path, capsys):
    return Lab(tmp_path, capsys)


SINGLE = 'say("fail" if config["d"] == 2 else "pass", behaviour=str(config["d"]), cost=0.01)'
PAIR = 'say("fail" if config["b"] == 2 and config["d"] == 2 else "pass", behaviour="x")'


# --- search -------------------------------------------------------------------------------


def test_single_culprit_is_found_and_reverted(lab):
    assert lab.run(SINGLE) == 0
    result = lab.result
    assert result["schema"] == 1 and result["status"] == "FOUND"
    assert result["culprit"] == [{"key": "d", "old": 1, "new": 2, "change": "changed"}]
    proposal = result["proposal"]
    assert proposal["kind"] == "targeted" and proposal["segment"] is None
    assert proposal["changes"] == [{"key": "d", "from": 2, "to": 1, "action": "set"}]
    assert proposal["patched"] == {**RELEASE, "d": 1}
    assert len(proposal["code"]) == 12 and len(proposal["fingerprint"]) == 64
    assert result["runs_used"] == sum(s["runs"] + s["errors"] for s in result["steps"])
    assert result["cost"] == pytest.approx(0.01 * result["runs_used"])
    assert "[reproduce]" in lab.stderr  # progress goes to stderr
    assert proposal["code"] in lab.stdout and "put back d" in lab.stdout
    assert "No held-out cases" in lab.stdout  # side effects were not checked: say so

    report = lab.report()
    for heading in ("## What broke", "## How we know", "## Proposed fix", "## Limits"):
        assert heading in report
    assert proposal["code"] in report and "No held-out cases" in report
    assert "one behaviour observed" in report and "first failure" in report
    assert "narrower one passed first" in report and "setting the replay ignores" in report
    assert "root cause" not in report.lower()


def test_two_change_interaction_needs_both(lab):
    assert lab.run(PAIR) == 0
    assert sorted(lab.culprit()) == ["b", "d"]
    # reverting either one is enough, so the proposal must not revert both
    assert len(lab.result["proposal"]["changes"]) == 1
    confirms = [s for s in lab.result["steps"] if s["phase"] == "confirm"]
    assert [s["outcome"] for s in confirms] == ["FAIL", "PASS", "PASS"]
    assert "together" in lab.report()


def test_every_failing_combination_of_five_is_found():
    # Search only, with a perfect oracle: ddmin must return exactly the needed set.
    keys = tuple("abcde")
    for bits in range(1, 32):
        needed = {k for i, k in enumerate(keys) if bits >> i & 1}
        found = tg.ddmin(keys, lambda s, needed=needed: "FAIL" if needed <= set(s) else "PASS")
        assert set(found) == needed


def test_undecided_subsets_make_the_search_inconclusive():
    with pytest.raises(tg.Stop):
        tg.ddmin(("a", "b", "c"), lambda s: "INCONCLUSIVE")


def test_flaky_failure_gets_more_runs_per_subset(lab):
    # The bad change fails on every 4th replay only: 3 runs per subset would often miss it.
    body = 'n = count()\nsay("fail" if config["d"] == 2 and n % 4 == 0 else "pass", ' \
           'behaviour=str(n % 3))'
    assert lab.run(body, "--reproduce-runs", 12) == 0
    assert lab.culprit() == ["d"]
    clean_search = [s for s in lab.result["steps"]
                    if s["phase"] == "search" and s["outcome"] == "PASS"]
    assert clean_search and all(s["runs"] == 11 for s in clean_search)  # 0.75**11 < 0.05
    assert any("flaky" in w for w in lab.result["warnings"])
    # The release varied, so clean runs are evidence even though they were all identical.
    assert "would pass" in lab.report() and "not a failure rate" not in lab.report()


def test_identical_clean_runs_are_evidence_if_the_release_varied(lab):
    body = """
    if config["d"] == 2: say("fail", behaviour=str(count()))
    say("pass", behaviour="same")
    """
    assert lab.run(body) == 0
    report = lab.report()
    assert "95% confidence" in report and "not a failure rate" not in report


@pytest.mark.parametrize("seen, validate, chance", [(6, 20, "less than 0.1%"), (1, 20, "12.2%")])
def test_flaky_warning_says_what_the_repair_runs_can_miss(lab, seen, validate, chance):
    body = f'say("fail" if config["d"] == 2 and count() % 10 < {seen} else "pass")'
    lab.run(body, "--max-runs", 100, "--validate-runs", validate)
    assert (f"The failure is flaky: it happened in {seen} of 10 runs. A fix that did nothing would "
            f"pass all {validate} repair runs {chance} of the time.") in lab.result["warnings"]


def warned(lab, *words) -> bool:
    return any(all(word in warning for word in words) for warning in lab.result["warnings"])


WEAK = """
if config["d"] == 2: say("fail")
say("fail" if config["a"] == 2 and count() % 3 == 1 else "pass")
"""


def test_a_culprit_weaker_than_the_release_is_flagged(lab):
    # "a" fails one run in three and is searched first; "d" fails always.
    assert lab.run(WEAK) in (0, 2)
    assert lab.culprit() == ["a"]
    assert warned(lab, "at least one other change probably breaks the agent too", "10 of 10")
    assert warned(lab, "another change", "Undoing the whole set")
    assert "probably breaks the agent too" in lab.stdout


def test_a_full_strength_culprit_is_not_flagged(lab):
    assert lab.run(SINGLE) == 0
    assert not warned(lab, "other")


def test_leave_one_out_runs_follow_the_strength_of_the_set(lab):
    # "a" and "b" together fail one run in five, "d" always.
    body = WEAK.replace('config["a"] == 2', 'config["a"] == config["b"] == 2').replace("% 3", "% 5")
    assert lab.run(body) in (0, 2)
    assert lab.culprit() == ["a", "b"]
    without = [s for s in lab.result["steps"] if s["label"].startswith("without")]
    assert len(without) == 2 and all(s["runs"] > 10 for s in without)


def test_runs_needed_to_see_a_flaky_failure():
    assert [tg.runs_to_see(rate) for rate in (1.0, 0.5, 0.25, 0.01)] == [1, 5, 11, 15]


def test_release_clean_is_not_reproducible(lab):
    assert lab.run('say("pass")') == 2
    assert lab.result["status"] == "NOT_REPRODUCIBLE" and lab.result["proposal"] is None
    assert "0 of 10" in lab.result["reason"]
    assert "NOT_REPRODUCIBLE" in lab.report()


def test_baseline_failing_too_is_not_reproducible(lab):
    assert lab.run('say("fail")') == 2
    assert lab.result["status"] == "NOT_REPRODUCIBLE" and lab.result["culprit"] == []
    assert "baseline" in lab.result["reason"].lower()


def test_identical_configs_are_not_reproducible(lab):
    assert lab.run(SINGLE, release=BASELINE) == 2
    assert lab.result["status"] == "NOT_REPRODUCIBLE" and lab.result["runs_used"] == 0


# --- errors, timeouts, budget -------------------------------------------------------------


def test_crash_is_never_counted_as_failure(lab):
    # The release always crashes with exit code 1, even after printing a "fail" verdict.
    body = """
    if config["d"] == 2:
        print(json.dumps({"verdict": "fail"}))
        raise RuntimeError("boom")
    say("pass")
    """
    assert lab.run(body) == 2
    assert lab.result["status"] == "INCONCLUSIVE"
    assert all(s["failures"] == 0 for s in lab.result["steps"])
    assert "boom" in lab.result["reason"]


def test_occasional_crash_is_retried(lab):
    body = 'if count() % 5 == 0: sys.exit(1)\n' + SINGLE
    assert lab.run(body) == 0
    assert lab.culprit() == ["d"]
    assert sum(s["errors"] for s in lab.result["steps"]) > 0


@pytest.mark.parametrize("command", ["run", "check"])
def test_a_few_crashes_at_the_start_do_not_end_it(lab, command):
    body = SINGLE if command == "run" else "if count() <= 5: sys.exit(1)\n" + SINGLE
    assert lab.run("if count() <= 5: sys.exit(1)\n" + SINGLE) == 0
    if command == "check":
        case = lab.folder / "case.json"
        lab.cli("regression", "--result", lab.result_path, "--out", case)
        (lab.folder / "count").unlink()
        lab.agent(body)
        assert lab.cli("check", "--case", case) == 0


def test_a_subset_that_only_crashes_does_not_stop_the_search(lab):
    # "a" without "b" is not a runnable config, but the answer can still be reached.
    assert lab.run('if config["a"] == 2 and config["b"] == 1: sys.exit(1)\n' + SINGLE) == 0
    assert lab.culprit() == ["d"]


@pytest.mark.parametrize("module", [tg, tg_apply])
@pytest.mark.parametrize("line", ["not json", "[1]", '{"verdict": "FAILED"}', "{}", "", "1",
                                  '{"verdict": ["fail"]}'])
def test_missing_or_malformed_verdict_is_an_error(module, line):
    replay = module.read_replay(line)
    assert replay["verdict"] is None and replay["reason"]


@pytest.mark.parametrize("module", [tg, tg_apply])
def test_verdict_is_the_last_non_empty_line(module):
    replay = module.read_replay('{"verdict": "fail"}\n{"verdict": "pass"}\n\n')
    assert replay["verdict"] == "pass"
    odd = module.read_replay('{"verdict": "fail", "reason": "a\u2028b"}\r\n')  # not a line end
    assert odd["verdict"] == "fail"


def test_timeout_is_an_error_not_a_failure(lab):
    body = 'if config["d"] == 2: time.sleep(30)\nsay("pass")'
    started = time.monotonic()
    assert lab.run(body, "--timeout", 0.5, "--reproduce-runs", 1) == 2
    assert time.monotonic() - started < 15
    assert lab.result["status"] == "INCONCLUSIVE" and "timed out" in lab.result["reason"]


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX process groups")
def test_timeout_also_stops_what_the_replay_started(lab):
    body = """
    import subprocess
    marker = str(here / "survived")
    late = "import time, pathlib; time.sleep(2); pathlib.Path(%r).write_text('x')" % marker
    subprocess.run([sys.executable, "-c", late])
    """
    lab.run(body, "--timeout", 0.7, "--reproduce-runs", 1)
    time.sleep(2)
    assert not (lab.folder / "survived").exists()


@pytest.mark.parametrize("cap", [15, 24, 30])
def test_running_out_of_budget_is_inconclusive(lab, cap):
    assert lab.run(SINGLE, "--max-runs", cap) == 2
    assert lab.result["status"] == "INCONCLUSIVE" and lab.result["culprit"] == []
    assert "budget" in lab.result["reason"] and lab.result["runs_used"] <= cap


def test_cost_cap_is_never_exceeded(lab):
    assert lab.run('say("pass", cost=1.0)', "--max-cost", 3) == 2
    assert lab.result["cost"] <= 3 and lab.result["status"] == "INCONCLUSIVE"
    assert "budget" in lab.result["reason"] and "cost" in lab.result["reason"]


def test_out_of_budget_while_repairing_keeps_the_culprit_but_proposes_nothing(lab):
    assert lab.run(SINGLE, "--max-runs", 50) == 2
    assert lab.result["status"] == "FOUND" and lab.culprit() == ["d"]
    assert lab.result["proposal"] is None and "budget" in lab.result["reason"]
    assert "no fix is proposed" in lab.stdout and "no fix is proposed" in lab.report()


# --- repair -------------------------------------------------------------------------------

SINGLE_INCIDENT = 'say("fail" if case == "incident" and config["d"] == 2 else "pass")'
HELDOUT = [{"id": "vip", "in_segment": True}, {"id": "small"}]


def test_segment_repair_leaves_other_cases_on_the_release(lab):
    # Held-out cases record the d value they saw: outside the segment it must be the release's.
    body = """
    if case != "incident":
        (here / ("%s-%s" % (case, config["d"]))).write_text("x")
        say("pass")
    say("fail" if config["d"] == 2 else "pass")
    """
    assert lab.run(body, "--segment", "high_value", heldout=HELDOUT) == 0
    proposal = lab.result["proposal"]
    assert proposal["kind"] == "segment" and proposal["segment"] == "high_value"
    assert proposal["changes"] == [{"key": "d", "from": 2, "to": 1, "action": "set"}]
    assert (lab.folder / "small-2").exists() and not (lab.folder / "vip-2").exists()
    first, *wider = lab.result["repairs"]
    assert first["validated"] and first["heldout_passes"] == first["heldout_runs"] == 6
    assert first["baseline_heldout_passes"] == 6
    assert [r["kind"] for r in wider] == ["targeted", "full_rollback"]
    assert not any(r["tested"] or r["validated"] for r in wider)
    assert "high_value" in lab.stdout and "No held-out cases" not in lab.stdout


def test_heldout_regression_rejects_the_segment_repair_and_widens(lab):
    # The release also breaks "small", which a segment override would leave broken.
    body = """
    if case == "vip":
        say("pass")
    say("fail" if config["d"] == 2 else "pass")
    """
    assert lab.run(body, "--segment", "high_value", heldout=HELDOUT) == 0
    kinds = [(r["kind"], r["tested"], r["validated"]) for r in lab.result["repairs"]]
    assert kinds == [("segment", True, False), ("targeted", True, True),
                     ("full_rollback", False, False)]
    assert lab.result["proposal"]["kind"] == "targeted"
    report = lab.report()  # the rejected segment repair is still reported
    assert "only for high_value | d | rejected, held-out cases got worse | 3 of 6 (6)" in report


def test_repair_that_stops_the_agent_working_is_not_a_repair(lab):
    # Reverting d alone avoids the failure but the agent then does nothing.
    body = """
    if config["d"] == 2: say("fail")
    say("pass" if config["a"] == config["d"] else "other")
    """
    assert lab.run(body) == 0
    assert lab.culprit() == ["d"]
    assert lab.result["proposal"]["kind"] == "full_rollback"
    assert lab.result["proposal"]["patched"] == BASELINE
    assert "did not finish the job" in lab.report()


def test_segment_without_held_out_cases_inside_it_is_flagged(lab):
    assert lab.run(SINGLE_INCIDENT, "--segment", "vip", heldout=[{"id": "small"}]) == 0
    assert warned(lab, "No held-out case is in segment vip")
    assert lab.run(SINGLE_INCIDENT, "--segment", "vip", heldout=HELDOUT) == 0
    assert not warned(lab, "No held-out case")


def test_one_held_out_run_allows_no_loss(lab):
    body = 'if case == "small": say("pass" if set(config.values()) == {1} else "other")\n'
    assert lab.run(body + SINGLE, "--heldout-runs", 1, heldout=[{"id": "small"}]) == 0
    assert lab.result["proposal"]["kind"] == "full_rollback"


def test_a_fix_below_the_baseline_is_flagged(lab):
    # One of the three held-out runs fails once the fix is on.
    body = """
    if case == "small": say("other" if config["a"] == 2 and count() == 2 else "pass")
    """ + "say('fail' if config['d'] == 2 else 'pass')"
    assert lab.run(textwrap.dedent(body), heldout=[{"id": "small"}]) == 0
    assert lab.result["proposal"]["kind"] == "targeted"
    assert warned(lab, "2 of 3", "baseline 3")


def test_heldout_picks_between_single_reverts(lab):
    # Reverting b breaks the held-out case, reverting d does not.
    body = """
    if case == "small": say("pass" if config["b"] == 2 or config["d"] == 1 else "other")
    say("fail" if config["b"] == 2 and config["d"] == 2 else "pass")
    """
    assert lab.run(body, heldout=[{"id": "small"}]) == 0
    assert [c["key"] for c in lab.result["proposal"]["changes"]] == ["d"]


def test_unhealthy_baseline_heldout_blocks_every_repair(lab):
    body = 'if case == "small": say("other")\n' + SINGLE
    assert lab.run(body, heldout=[{"id": "small"}]) == 2
    assert lab.result["status"] == "FOUND" and lab.result["proposal"] is None
    assert "held-out" in lab.result["reason"]


def test_segment_cannot_unset_an_added_key(lab):
    body = 'say("fail" if "x" in config else "pass")'
    assert lab.run(body, "--segment", "s", baseline={"a": 1}, release={"a": 2, "x": 1}) == 0
    assert lab.result["proposal"]["kind"] == "targeted"
    assert lab.result["proposal"]["changes"] == [
        {"key": "x", "from": 1, "to": None, "action": "remove"}]
    assert lab.result["proposal"]["patched"] == {"a": 2}
    assert "x: (not set) -> 1" in lab.stdout
    report = lab.report()
    assert "+ x (not set)" in report and "x: (not set) -> 1" in report


# --- config changes -----------------------------------------------------------------------


def test_diff_lists_added_removed_nested_and_dotted_keys(lab):
    old = {"m": {"name": "x", "t": 0}, "gone": None, "a.b": 1, "a": {"b": 1}, "l": [1, 2]}
    new = {"m": {"name": "y", "t": 0}, "a.b": 2, "a": {"b": 3}, "l": [1], "n": {"p": True}}
    assert list(tg.diff_configs(old, new).values()) == [
        {"key": "m.name", "old": "x", "new": "y", "change": "changed"},
        {"key": '"a.b"', "old": 1, "new": 2, "change": "changed"},
        {"key": "a.b", "old": 1, "new": 3, "change": "changed"},
        {"key": "l", "old": [1, 2], "new": [1], "change": "changed"},
        {"key": "n.p", "old": None, "new": True, "change": "added"},
        {"key": "gone", "old": None, "new": None, "change": "removed"},
    ]
    files = ["--baseline", lab.write("o.json", old), "--release", lab.write("n.json", new)]
    assert lab.cli("diff", *files) == 0
    lines = lab.stdout.splitlines()
    assert '  m.name: "x" -> "y"' in lines
    assert "  gone: null -> (not set)" in lines  # a null value is not the same as no value
    assert "  n.p: (not set) -> true" in lines


@pytest.mark.parametrize("old, new", [
    ({}, {"n": {"p": 1, "q": {}}}),
    ({"n": {"p": 1, "q": {"r": 2}}}, {}),
    ({"n": {"p": 1}}, {"n": {}}),
    ({"n": {}}, {"n": {"p": 1}}),
    ({"n": {}}, {}),
    ({"n": 1}, {"n": {"p": 1}}),
    ({"n": {"p": 1}}, {"n": [1]}),
    ({"n": True}, {"n": 1}),
    ({"n": None}, {}),
    ({"x.y": {"z.w": 1}, "x": {"y": 2}}, {"x.y": {"z.w": 2, "k": 0}}),
])
def test_reverting_every_change_gives_exactly_the_baseline(old, new):
    changes = tg.diff_configs(old, new)
    job = SimpleNamespace(old=old, release_config=new)
    assert changes
    assert tg.canonical(tg.revert(job, changes)) == tg.canonical(old)
    assert tg.canonical(tg.revert(job, [])) == tg.canonical(new)


def test_nested_dotted_culprit_end_to_end(lab):
    body = 'say("fail" if config.get("tools", {}).get("v1.refund") == "auto" else "pass")'
    old = {"tools": {"v1.refund": "manual", "v1": {"refund": "auto"}}, "k": 1}
    new = {"tools": {"v1.refund": "auto", "v1": {"refund": "manual"}}, "j": 2}
    assert lab.run(body, baseline=old, release=new) == 0
    assert lab.culprit() == ['tools."v1.refund"']
    patched = lab.result["proposal"]["patched"]
    assert patched == {"tools": {"v1.refund": "manual", "v1": {"refund": "manual"}}, "j": 2}


# --- apply, regression, check -------------------------------------------------------------


@pytest.fixture
def solved(lab):
    assert lab.run(SINGLE) == 0
    lab.live = lab.write("live.json", RELEASE)
    lab.code = lab.result["proposal"]["code"]
    return lab


def apply(lab, *extra, code=None) -> int:
    return lab.cli("apply", "--result", lab.result_path, "--config", lab.live,
                   "--code", code or lab.code, *extra)


def test_apply_writes_the_fix_and_a_backup(solved):
    before = solved.live.read_bytes()
    assert apply(solved) == 0
    assert json.loads(solved.live.read_text()) == {**RELEASE, "d": 1}
    assert (solved.folder / "live.json.bak").read_bytes() == before


def test_apply_never_overwrites_an_older_backup(solved):
    (solved.folder / "live.json.bak").write_text("older")
    assert apply(solved) == 0
    assert (solved.folder / "live.json.bak").read_text() == "older"
    assert json.loads((solved.folder / "live.json.bak1").read_text()) == RELEASE


def test_apply_to_another_file_leaves_live_alone(solved):
    out = solved.folder / "new.json"
    assert apply(solved, "--out", out) == 0
    assert json.loads(out.read_text())["d"] == 1
    assert json.loads(solved.live.read_text()) == RELEASE
    assert not list(solved.folder.glob("*.bak*"))


@pytest.mark.skipif(sys.platform == "win32", reason="symlinks need rights on Windows")
def test_apply_follows_a_symlink_and_keeps_permissions(solved):
    solved.live.chmod(0o600)
    link = solved.folder / "link.json"
    link.symlink_to(solved.live)
    solved.live, real = link, solved.live
    assert apply(solved) == 0
    assert link.is_symlink() and json.loads(real.read_text())["d"] == 1
    assert real.stat().st_mode & 0o777 == 0o600


def test_apply_and_regression_leave_other_files_alone(solved):
    (solved.folder / "live.json.tmp").write_text("mine")
    before = {path.name for path in solved.folder.iterdir()}
    assert apply(solved) == 0
    assert (solved.folder / "live.json.tmp").read_text() == "mine"
    assert {path.name for path in solved.folder.iterdir()} - before == {"live.json.bak"}

    for content in ('{"a": 1}', "notes"):
        other = solved.folder / "other.json"
        other.write_text(content)
        args = ["--result", solved.result_path, "--out", other]
        assert solved.cli("regression", *args) == 1 and other.read_text() == content
    other.unlink()
    assert solved.cli("regression", *args) == 0
    assert solved.cli("regression", *args) == 0  # replacing a regression case is fine
    nested = solved.folder / "new" / "cases" / "case.json"  # missing folders are made
    assert solved.cli("regression", "--result", solved.result_path, "--out", nested) == 0
    assert nested.exists()


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX permissions")
def test_new_files_get_ordinary_permissions(solved):
    case, plain = solved.folder / "case.json", solved.folder / "plain"
    plain.write_text("")
    assert solved.cli("regression", "--result", solved.result_path, "--out", case) == 0
    assert case.stat().st_mode == plain.stat().st_mode


def test_apply_refuses_a_wrong_code(solved):
    assert apply(solved, code="000000000000") == 2
    assert json.loads(solved.live.read_text()) == RELEASE
    assert not list(solved.folder.glob("*.bak*"))


def test_apply_refuses_a_changed_live_config(solved):
    solved.live.write_text(json.dumps({**RELEASE, "a": 3}))
    assert apply(solved) == 2
    assert json.loads(solved.live.read_text())["a"] == 3
    assert "changed" in solved.stderr


def test_apply_refuses_a_proposal_edited_after_approval(solved):
    result = solved.result
    result["proposal"]["patched"]["a"] = 99
    solved.write("result.json", result)
    assert apply(solved) == 2
    assert json.loads(solved.live.read_text()) == RELEASE


def test_apply_refuses_segment_proposals_and_prints_the_overrides(lab):
    assert lab.run(SINGLE, "--segment", "high_value") == 0
    lab.live, lab.code = lab.write("live.json", RELEASE), lab.result["proposal"]["code"]
    assert apply(lab) == 2
    assert json.loads(lab.live.read_text()) == RELEASE
    assert "high_value" in lab.stderr and "d = 1" in lab.stderr


def test_apply_refuses_when_nothing_was_proposed(lab):
    assert lab.run('say("pass")') == 2
    lab.live, lab.code = lab.write("live.json", RELEASE), "x"
    assert apply(lab) == 2


def test_regression_then_check(solved):
    case = solved.folder / "case.json"
    assert solved.cli("regression", "--result", solved.result_path, "--out", case) == 0
    saved = json.loads(case.read_text())
    assert saved["failing_config"] == RELEASE and saved["repaired_config"]["d"] == 1
    assert solved.cli("check", "--case", case) == 0

    solved.agent('say("fail")')  # the repair no longer holds
    assert solved.cli("check", "--case", case, "--runs", 2) == 1
    solved.agent('say("other")')  # avoids the failure without doing the job
    assert solved.cli("check", "--case", case, "--runs", 2) == 1
    solved.agent('say("pass")')  # the failing config no longer fails: the check proves nothing
    assert solved.cli("check", "--case", case, "--runs", 2) == 1
    solved.agent("sys.exit(1)")
    assert solved.cli("check", "--case", case, "--runs", 2) == 2


def test_regression_of_a_flaky_failure_uses_enough_runs(lab):
    body = 'say("fail" if config["d"] == 2 and count() % 4 == 0 else "pass")'
    assert lab.run(body, "--reproduce-runs", 12) == 0
    case = lab.folder / "case.json"
    assert lab.cli("regression", "--result", lab.result_path, "--out", case) == 0
    assert json.loads(case.read_text())["runs"] == 11
    assert lab.cli("check", "--case", case) == 0


def test_regression_needs_a_validated_fix_and_keeps_its_input(solved):
    assert solved.cli("regression", "--result", solved.result_path,
                      "--out", solved.result_path) == 1
    assert solved.run('say("pass")') == 2
    out = solved.folder / "case.json"
    assert solved.cli("regression", "--result", solved.result_path, "--out", out) == 2
    assert not out.exists()


@pytest.mark.parametrize("content", ["not json", "[]", "{}", '{"schema": 2}',
                                     '{"schema": 1, "status": "FOUND"}'])
def test_files_that_are_not_results_are_refused(lab, content):
    path = lab.folder / "odd.json"
    path.write_text(content)
    assert lab.cli("report", "--result", path) == 1
    assert lab.cli("check", "--case", path) == 1


# --- command line -------------------------------------------------------------------------


def test_paths_and_case_ids_with_spaces(tmp_path, capsys):
    folder = tmp_path / "my agent's files"
    folder.mkdir()
    lab = Lab(folder, capsys)
    body = 'assert case == "big refund; $HOME"\n' + SINGLE
    assert lab.run(body, "--case", "big refund; $HOME") == 0
    assert lab.culprit() == ["d"]


@pytest.mark.parametrize("body", [SINGLE, PAIR])
def test_parallel_gives_the_same_answer(lab, body):
    assert lab.run(body) == 0
    alone = lab.result
    assert lab.run(body, "--parallel", 4) == 0
    together = lab.result
    for field in ("status", "culprit", "proposal"):
        assert together[field] == alone[field]


@pytest.mark.parametrize("module", [tg, tg_apply])
def test_windows_commands_keep_backslashes(module):
    parts = module.split_command(r'"C:\Program Files\py.exe" C:\a\replay.py --c={config}', True)
    assert parts == [r"C:\Program Files\py.exe", r"C:\a\replay.py", "--c={config}"]


def test_dry_run_of_identical_configs(lab):
    assert lab.run(SINGLE, "--dry-run", release=BASELINE) == 0
    assert "No differences" in lab.stdout and "-" not in lab.stdout.split("Worst case")[1][:5]


def test_dry_run_replays_nothing(lab):
    assert lab.run("count()\n" + SINGLE, "--dry-run") == 0
    assert not (lab.folder / "count").exists() and not lab.result_path.exists()
    assert "5 changes" in lab.stdout and "Worst case" in lab.stdout
    assert "--max-runs 240 is the hard limit; reaching it gives INCONCLUSIVE." in lab.stdout


def test_worst_case_covers_real_runs(lab):
    assert lab.run(PAIR, "--dry-run", heldout=[{"id": "x"}]) == 0
    worst = int(lab.stdout.split("Worst case ")[1].split()[0])
    assert lab.run(PAIR, heldout=[{"id": "x"}]) == 0
    assert lab.result["runs_used"] <= worst


@pytest.mark.parametrize("extra", [
    ["--replay", "python replay.py"],               # no {config}
    ["--replay", "no-such-program-here {config}"],  # not installed
    ["--replay", ""],
    ["--reproduce-runs", "0"],
    ["--parallel", "0"],
    ["--no-such-option"],
    ["--out", "missing-folder/result.json"],
])
def test_usage_errors_exit_1(lab, extra):
    assert lab.run(SINGLE, *extra) == 1


@pytest.mark.parametrize("heldout", [
    [{"id": "incident"}], [{"id": "x"}, {"id": "x"}], ["x"], [{}], [{"id": 5}], {"id": "x"},
    [{"id": "x", "in_segment": "yes"}], [{"id": "x", "in_segment": 1}],
    [{"id": "x", "in_segment": None}],
])
def test_bad_heldout_files_exit_1(lab, heldout):
    assert lab.run(SINGLE, heldout=heldout) == 1


def test_heldout_needs_the_case_placeholder(lab):
    replay = f"{shlex.quote(sys.executable)} replay.py {{config}}"
    assert lab.run(SINGLE, "--replay", replay, heldout=[{"id": "small"}]) == 1
    assert "{case}" in lab.stderr


@pytest.mark.parametrize("content", ["my notes", "{}", ""])
def test_run_refuses_to_replace_a_file_that_is_not_a_result(lab, content):
    lab.result_path.write_text(content)
    assert lab.run("count()\n" + SINGLE) == 1
    assert lab.result_path.read_text() == content and not (lab.folder / "count").exists()


def test_run_may_replace_an_older_result(lab):
    assert lab.run('say("pass")') == 2
    assert lab.run(SINGLE) == 0 and lab.result["status"] == "FOUND"


def test_an_unwritable_result_is_noticed_before_the_first_replay(lab):
    for out in (lab.folder / "missing" / "r.json", lab.folder):
        assert lab.run("count()\n" + SINGLE, "--out", out) == 1
    assert not (lab.folder / "count").exists()


def test_result_may_not_overwrite_an_input(lab):
    assert lab.run(SINGLE, "--out", lab.folder / "bad.json") == 1
    assert json.loads((lab.folder / "bad.json").read_text()) == RELEASE


def test_configs_holding_secrets_are_refused_and_never_printed(lab):
    fake = "sk-" + "abc123" * 5
    assert lab.run(SINGLE, release={**RELEASE, "llm": {"api_key": fake}}) == 1
    assert not lab.result_path.exists() and fake not in lab.stdout + lab.stderr
    files = ["--baseline", lab.folder / "good.json", "--release", lab.folder / "bad.json"]
    assert lab.cli("diff", *files) == 1
    assert "secret" in lab.stderr and fake not in lab.stdout + lab.stderr
    assert lab.run(SINGLE, release={**RELEASE, "db_password": "hunter2222"}) == 1
    assert "error: db_password looks like a secret" in lab.stderr
    assert "hunter2222" not in lab.stderr


def test_secrets_in_replay_output_are_hidden(lab):
    fake = "sk-" + "abc123" * 5
    assert lab.run(f'sys.exit("bad key {fake}")') == 2
    assert "(hidden)" in lab.result["reason"]
    assert fake not in lab.stdout + lab.stderr + lab.result_path.read_text()


@pytest.mark.parametrize("config", [
    {"max_tokens": 4096}, {"api_key": "$OPENAI_KEY_2"}, {"reset_password": "manager_approval"},
    {"password": "vault/app/key1"}, {"password": "env:DB_PASS_1"}, {"url": "https://a.test:8080/x"},
    {"url": "postgres://app:${DB_PASS_1}@db/x"},
    {"cache_key": "prompt-v2-2024"}, {"model_key": "sonnet-4-5"},
])
def test_ordinary_settings_are_not_mistaken_for_secrets(config):
    assert not tg.SECRET.search(tg.canonical(config))


@pytest.mark.parametrize("module", [tg, tg_apply])
@pytest.mark.parametrize("text", ["postgres://app:hunter2@db/x", "Bearer hunter2abcdef123456789"])
def test_secrets_inside_values_are_recognised(module, text):
    assert module.SECRET.search(text)
    assert "hunter2" not in module.read_replay("", text)["reason"]


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX signals")
def test_stopping_the_tool_stops_the_replay(lab):
    replay = lab.agent('(here / "started").write_text("x")\ntime.sleep(2)\n'
                       '(here / "survived").write_text("x")')
    good, bad = lab.write("good.json", BASELINE), lab.write("bad.json", RELEASE)
    process = subprocess.Popen(  # noqa: S603 (runs our own script)
        [sys.executable, str(ENGINE), "run", "--baseline", str(good), "--release", str(bad),
         "--replay", replay, "--out", str(lab.result_path)],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + 10
    while not (lab.folder / "started").exists() and time.monotonic() < deadline:
        time.sleep(0.05)
    process.send_signal(signal.SIGTERM)
    assert process.wait(timeout=10) == 130
    time.sleep(2.2)
    assert not (lab.folder / "survived").exists()
    assert lab.result["status"] == "INCONCLUSIVE" and "stopped" in lab.result["reason"]


# --- packaging: each script is sent to the buyer's machine alone --------------------------


@pytest.mark.parametrize("script", [ENGINE, APPLY])
def test_each_script_keeps_the_marketplace_rules(script):
    source = script.read_text(encoding="utf-8")
    assert len(script.read_bytes()) < 20_000
    assert source.startswith("#!/usr/bin/env python3\n")
    for word in ("Purpose:", "Inputs:", "Outputs:"):
        assert word in source
    for banned in ("shell=True", "environ", "getenv", "eval(", "exec(", "http", "socket",
                   "import trustgate"):
        assert banned not in source


def test_each_script_works_alone_from_another_folder(tmp_path):
    project = tmp_path / "project"
    project.mkdir()
    lab = Lab(project, None)
    replay = lab.agent(SINGLE).replace(shlex.quote(str(project / "replay.py")), "replay.py")
    lab.write("good.json", BASELINE)
    lab.write("bad.json", RELEASE)

    def alone(script: Path, *args) -> str:
        folder = tmp_path / f"only-{script.stem}"
        folder.mkdir(exist_ok=True)
        shutil.copy(script, folder / "copy.py")
        done = subprocess.run(  # noqa: S603 (runs our own script)
            [sys.executable, "-I", str(folder / "copy.py"), *args], cwd=project,
            capture_output=True, text=True, check=False)
        assert done.returncode == 0, done.stderr
        return done.stdout

    configs = ["--baseline", "good.json", "--release", "bad.json"]
    assert "d: 1 -> 2" in alone(ENGINE, "diff", *configs)
    assert "FOUND" in alone(ENGINE, "run", *configs, "--replay", replay, "--out", "result.json")
    code = lab.result["proposal"]["code"]
    assert code in alone(APPLY, "report", "--result", "result.json")
    alone(APPLY, "regression", "--result", "result.json", "--out", "case.json")
    alone(APPLY, "check", "--case", "case.json")
    alone(APPLY, "apply", "--result", "result.json", "--config", "bad.json", "--code", code)
    assert json.loads((project / "bad.json").read_text())["d"] == 1
