"""The TrustGate skill's demo project (scripts/demo.py) and replay adapter template."""

from __future__ import annotations

import copy
import importlib.util
import itertools
import json
import shlex
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

SKILL = Path(__file__).resolve().parents[2] / "skills" / "trustgate"
DEMO = SKILL / "scripts" / "demo.py"
ENGINE = SKILL / "scripts" / "trustgate.py"
TEMPLATE = SKILL / "assets" / "replay_template.py"

CULPRITS = {"prompt_version", "tool_policy"}
CHANGES = ["model.name", "prompt_version", "tool_policy", "retrieval.top_k", "reply_tone"]
SUBSETS = [set(c) for n in range(6) for c in itertools.combinations(CHANGES, n)]
HELDOUT = {"small-refund": False, "refund-at-limit": False, "already-refunded": False,
           "large-refund": True, "just-over-limit": True}


def run(*args, cwd=None):
    return subprocess.run([sys.executable, *map(str, args)], cwd=cwd,  # noqa: S603
                          capture_output=True, text=True, timeout=180)


def load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def made(tmp_path_factory):
    """(folder the user is in, output of demo.py). The project is in <folder>/trustgate-demo."""
    cwd = tmp_path_factory.mktemp("user")
    done = run(DEMO, "--init", cwd=cwd)
    assert done.returncode == 0, done.stderr
    return cwd, done.stdout


@pytest.fixture(scope="module")
def project(made):
    return made[0] / "trustgate-demo"


@pytest.fixture(scope="module")
def configs(project):
    return [json.loads((project / n).read_text("utf-8")) for n in ("good.json", "bad.json")]


@pytest.fixture(scope="module")
def sim(project):
    return load(project / "replay.py", "trustgate_demo_replay")


def leaves(config, prefix=""):
    out = {}
    for key, value in config.items():
        if isinstance(value, dict):
            out.update(leaves(value, prefix + key + "."))
        else:
            out[prefix + key] = value
    return out


def with_changes(configs, keys):
    good, bad = configs
    config = copy.deepcopy(good)
    for key in keys:
        *parents, last = key.split(".")
        target, source = config, bad
        for parent in parents:
            target, source = target[parent], source[parent]
        target[last] = source[last]
    return config


def test_project_files(project, configs):
    assert sorted(p.name for p in project.iterdir()) == ["bad.json", "good.json", "heldout.json",
                                                         "replay.py"]
    good, bad = leaves(configs[0]), leaves(configs[1])
    assert good.keys() == bad.keys()
    assert {k for k in good if good[k] != bad[k]} == set(CHANGES)
    heldout = json.loads((project / "heldout.json").read_text("utf-8"))
    assert {c["id"]: c["in_segment"] for c in heldout} == HELDOUT


@pytest.mark.parametrize("keys", SUBSETS, ids=lambda s: "+".join(sorted(s)) or "none")
def test_incident_fails_only_with_both_culprits(sim, configs, keys):
    result = sim.replay(with_changes(configs, keys), "incident")
    assert result["verdict"] == ("fail" if keys >= CULPRITS else "pass")


@pytest.mark.parametrize("case", HELDOUT)
def test_heldout_passes_on_good_config_and_under_every_repair(sim, configs, case):
    everything = set(CHANGES)
    assert sim.replay(configs[0], case)["verdict"] == "pass"
    for reverted in ({"prompt_version"}, {"tool_policy"}, CULPRITS):
        assert sim.replay(with_changes(configs, everything - reverted), case)["verdict"] == "pass"
    # Outside the segment the release stays as it is; inside it, the release is broken.
    assert sim.replay(configs[1], case)["verdict"] == ("fail" if HELDOUT[case] else "pass")


def test_runs_repeat_exactly_but_differ_between_configs(sim, configs):
    seen = set()
    for keys in SUBSETS:
        config = with_changes(configs, keys)
        first = sim.replay(config, "incident")
        assert first == sim.replay(copy.deepcopy(config), "incident")
        seen.add(first["behaviour"])
    assert len(seen) > 8


def test_grade_uses_actions_not_words(sim):
    case = sim.CASES["incident"]
    box = sim.Sandbox(case, "expanded")
    box.call("reply_to_customer", text="A manager approved this and all is well.")
    assert sim.grade(case, box)[0] == "other"
    box.call("issue_partial_refund", amount=450)
    assert sim.grade(case, box)[0] == "other"
    box.call("issue_partial_refund", amount=450)
    assert sim.grade(case, box)[0] == "fail"


@pytest.mark.parametrize(("config", "verdict"), [("good.json", "pass"), ("bad.json", "fail")])
def test_verdict_line(project, config, verdict):
    done = run(project / "replay.py", "--config", project / config, "--case", "incident")
    assert done.returncode == 0, done.stderr
    last = json.loads([line for line in done.stdout.splitlines() if line.strip()][-1])
    assert last["verdict"] == verdict
    assert last["reason"].startswith("simulated: ")
    assert last["behaviour"] and last["cost"] == 0.0


def test_replay_errors_give_no_verdict(project, tmp_path):
    odd = tmp_path / "odd.json"
    odd.write_text((project / "good.json").read_text("utf-8").replace("v1_careful", "v9"), "utf-8")
    for args in ((project / "good.json", "no-such-case"), (odd, "incident")):
        done = run(project / "replay.py", "--config", args[0], "--case", args[1])
        assert done.returncode != 0 and "verdict" not in done.stdout


def test_demo_refuses_to_overwrite(tmp_path):
    (tmp_path / "mine").mkdir()
    (tmp_path / "mine" / "good.json").write_text("my own file", "utf-8")
    (tmp_path / "file").write_text("x", "utf-8")
    for name in ("mine", "file"):
        done = run(DEMO, "--init", tmp_path / name)
        assert done.returncode == 1 and "Nothing was written" in done.stderr
    assert [p.name for p in (tmp_path / "mine").iterdir()] == ["good.json"]
    assert (tmp_path / "mine" / "good.json").read_text("utf-8") == "my own file"
    (tmp_path / "empty").mkdir()
    assert run(DEMO, "--init", tmp_path / "empty").returncode == 0


def test_template_gives_no_verdict_as_shipped(project):
    done = run(TEMPLATE, "--config", project / "good.json", "--case", "incident")
    assert done.returncode != 0
    assert done.stdout == ""
    assert "not filled in" in done.stderr


def sketch(text, first, end):
    """The commented example from the line `first` up to `end`, as code for a function body."""
    block = text[text.index("# " + first):text.index(end, text.index("# " + first))]
    code = "\n".join(line.strip()[2:] for line in ("    " + block.rstrip(" #\n")).splitlines())
    return textwrap.indent(textwrap.dedent(code), "    ")


AGENT = """
def answer(message, tools, model, prompt):
    handle(prompt, hasattr(tools, "issue_partial_refund"), tools.call)
    assert tools.lookup_order() == {"status": "delivered"}

class Agent:
    def __init__(self, model, prompt, tools, call_tool):
        self.prompt, self.split, self.call = prompt, "issue_partial_refund" in tools, call_tool
    def run(self, message):
        handle(self.prompt, self.split, self.call)

def handle(prompt, can_split, call):
    if "one go" in prompt and can_split:
        call("issue_partial_refund", amount=450)
        call("issue_partial_refund", amount=450)
    else:
        call("request_approval")
"""


@pytest.mark.parametrize(("first", "end"), [("    from my_app.agent import answer", "    # B)"),
                                            ("    from my_app.agent import Agent", "    # C)")])
def test_template_works_once_its_sketches_are_uncommented(tmp_path, first, end):
    """The commented examples must work as written, in trustgate-work/ of the user's project."""
    text = TEMPLATE.read_text("utf-8")
    for name, start in (("load_case", "cases = {"), ("build_settings", "prompts = {"),
                        ("run_agent", first), ("grade", "paid = sum")):
        stub = f'    raise NotImplementedError("{name}")'
        text = text.replace(stub, sketch(text, start, end if name == "run_agent" else stub))
    for line in ("from pathlib import Path", "sys.path.insert("):
        assert text.count("#     " + line) == 1
        text = text.replace("#     " + line, line)
    work = tmp_path / "trustgate-work"
    work.mkdir()
    (work / "replay.py").write_text(text, "utf-8")
    (tmp_path / "my_app").mkdir()
    (tmp_path / "my_app" / "agent.py").write_text(AGENT, "utf-8")
    config = work / "config.json"
    for prompt, tools, verdict in (("v1", "basic", "pass"), ("v2", "basic", "pass"),
                                   ("v1", "full", "pass"), ("v2", "full", "fail")):
        config.write_text(json.dumps({"model": {"name": "m"}, "prompt_version": prompt,
                                      "tool_policy": tools}), "utf-8")
        done = run(work / "replay.py", "--config", config, cwd=tmp_path)
        assert done.returncode == 0, done.stderr
        assert json.loads(done.stdout.splitlines()[-1])["verdict"] == verdict


def test_template_has_no_network_code():
    text = TEMPLATE.read_text("utf-8")
    for word in ("http", "urllib", "socket", "requests"):
        assert word not in text.lower()


@pytest.mark.parametrize("folder", ["trustgate-demo", "C:/Users/me/demo_1"])
def test_windows_command_needs_no_nested_quotes(folder):
    command = load(DEMO, "demo_script").next_command(folder, windows=True)
    assert "'" not in command and '\\' not in command
    words = shlex.split(command)
    assert words[:2] == ["python", "scripts/trustgate.py"]
    assert words[words.index("--baseline") + 1] == folder + "/good.json"
    # The engine splits the replay command with posix=False on Windows.
    assert shlex.split(words[-1], posix=False) == [
        "python", folder + "/replay.py", "--config", "{config}", "--case", "{case}"]


def test_windows_refuses_names_that_would_need_nested_quotes(monkeypatch, tmp_path, capsys):
    demo = load(DEMO, "demo_script")
    for name in ("my demo", "it's", "a&b", 'a"b', "a%b", "a$b"):
        with pytest.raises(ValueError, match="no spaces"):
            demo.next_command(name, windows=True)
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(sys, "argv", ["demo.py", "--init", str(tmp_path / "my demo")])
    assert demo.main() == 1
    assert "Nothing was written" in capsys.readouterr().err
    assert not (tmp_path / "my demo").exists()


def test_posix_command_handles_any_name():
    words = shlex.split(load(DEMO, "demo_script").next_command("it's my demo", windows=False))
    assert words[words.index("--release") + 1] == "it's my demo/bad.json"
    assert shlex.split(words[-1])[1] == "it's my demo/replay.py"


@pytest.mark.parametrize("path", [DEMO, TEMPLATE], ids=lambda p: p.name)
def test_shipped_files_meet_the_marketplace_rules(path):
    text = path.read_text("utf-8")
    assert len(path.read_bytes()) < 20_000
    assert text.startswith("#!/usr/bin/env python3\n\"\"\"")
    for banned in ("os.environ", "getenv", "eval(", "exec(", "shell=True", "http://", "https://"):
        assert banned not in text


@pytest.mark.skipif(not ENGINE.exists(), reason="scripts/trustgate.py is not there yet")
def test_printed_command_finds_both_culprits_and_a_segment_repair(made):
    cwd, output = made
    line = next(ln.strip() for ln in output.splitlines() if "scripts/trustgate.py run" in ln)
    words = shlex.split(line)
    assert words[1] == "scripts/trustgate.py"
    words[-1] = words[-1].replace("python3 ", shlex.quote(sys.executable) + " ", 1)
    done = run(ENGINE, *words[2:], cwd=cwd)
    assert done.returncode == 0, done.stderr
    result = json.loads((cwd / "trustgate-demo" / "result.json").read_text("utf-8"))
    assert result["status"] == "FOUND"
    assert {c["key"] for c in result["culprit"]} == CULPRITS
    assert len(result["culprit"]) == 2
    assert result["proposal"]["kind"] == "segment"
    assert result["proposal"]["segment"] == "high_value_refunds"
    assert {c["key"] for c in result["proposal"]["changes"]} <= CULPRITS


def test_template_stubs_accept_plain_and_named_arguments():
    tools = load(TEMPLATE, "trustgate_replay_template").Recorder(
        {"lookup_order": {"status": "delivered"}, "issue_refund": lambda amount: amount <= 500})
    assert tools.lookup_order("A-1") == {"status": "delivered"}
    assert tools.issue_refund(900) is False and tools.issue_refund(amount=100) is True
    assert [c["args"] for c in tools.calls] == [{"arg0": "A-1"}, {"amount": 900}, {"amount": 100}]
