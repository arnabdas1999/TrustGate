#!/usr/bin/env python3
"""Replay adapter for TrustGate: a pattern for the replay.py in your own project.

Purpose  Runs YOUR agent once, with one config, on one case, and prints a verdict. TrustGate
         calls it many times with different configs to see which changes cause the failure.
Inputs   --config FILE  JSON settings for this run      --case ID  which input to replay
Outputs  The last line printed is JSON: {"verdict": "pass" | "fail" | "other", "reason": ...,
         "behaviour": ...}. Any error exits nonzero and prints no verdict.

    python replay.py --config some-config.json --case incident

Fill in the four TODO functions and keep the rest. Before you use it, check four things:
  1. SAFE: the agent can only reach stubs or test data. No live database, payment, email or
     customer. A replay repeats the failure on purpose, dozens of times.
  2. FRESH: every run starts from the same state. Nothing is left over from the run before.
  3. WIRED: EVERY setting that changed in the release really reaches the agent. A setting that
     this file ignores looks harmless even when it is to blame. Go through the changed settings
     one by one and find the line below that uses each.
  4. FACTUAL: grade() looks at what the agent DID (recorded tool calls, test database rows),
     not at what it said, and does not ask an LLM.

Until it is filled in, this file exits with an error, so it cannot give a false pass. Then
check it by hand: the old config should print "pass" and the release config "fail".
"""

from __future__ import annotations

import argparse
import inspect
import json
import sys
from typing import Any

# Python looks for imports next to this file. If it is in a subfolder of your project, such as
# trustgate-work/, add the project root before importing your agent:
#
#     from pathlib import Path
#     sys.path.insert(0, str(Path(__file__).resolve().parents[1]))   # one folder up

VERDICTS = ("pass", "fail", "other")
REQUIRED = object()


class Recorder:
    """Stub tools. Records every call and returns canned answers; nothing real happens.

        tools = Recorder({"lookup_order": {"status": "delivered"},
                          "issue_refund": lambda amount: {"ok": amount <= 500}})
        tools.call("issue_refund", amount=900)   # returns {"ok": False}
        tools.issue_refund(amount=900)           # the same, and so is issue_refund(900)
        tools.calls                              # [{"tool": "issue_refund", "args": ...}]
    """

    def __init__(self, stubs: dict[str, Any]) -> None:
        self.stubs = stubs
        self.calls: list[dict[str, Any]] = []

    def call(self, name: str, /, *unnamed: Any, **args: Any) -> Any:
        if name not in self.stubs:
            raise KeyError(f"the agent called {name!r}, which has no stub; add one")
        stub = self.stubs[name]
        if unnamed and callable(stub):  # record arguments under the stub's own names
            args = dict(inspect.signature(stub).bind(*unnamed, **args).arguments)
        elif unnamed:
            args = {**{f"arg{i}": value for i, value in enumerate(unnamed)}, **args}
        result = stub(**args) if callable(stub) else stub
        self.calls.append({"tool": name, "args": args, "result": result})
        return result

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_") or name not in self.stubs:
            raise AttributeError(f"no stub for {name!r}; add one if the agent needs it")
        return lambda *unnamed, **args: self.call(name, *unnamed, **args)


def setting(config: dict[str, Any], path: str, default: Any = REQUIRED) -> Any:
    """Reads a nested setting: setting(config, "model.name").

    If the release ADDED a setting, some configs will not contain it. Pass the default your
    application uses in that situation, so the replay behaves like the real thing.
    """
    value: Any = config
    for key in path.split("."):
        if not isinstance(value, dict) or key not in value:
            if default is REQUIRED:
                raise KeyError(f"setting {path!r} is missing from the config")
            return default
        value = value[key]
    return value


# --------------------------------------------------------------------------------------------
# TODO 1: the case. Return the input that made the agent misbehave, for this case id.
# --------------------------------------------------------------------------------------------
def load_case(case_id: str) -> dict[str, Any]:
    # Add held-out cases here too: other inputs the agent must keep handling correctly.
    # Raise an error for an unknown id. Remove names, emails and other personal data first.
    #
    # cases = {
    #     "incident":     {"message": "Refund order A-1001, $900", "expect": "approval"},
    #     "small-refund": {"message": "Refund order A-1002, $120", "expect": "refund"},
    # }
    # return cases[case_id]
    raise NotImplementedError("load_case")


# --------------------------------------------------------------------------------------------
# TODO 2: the settings. Turn config values into the model, prompt and tools your agent needs.
# --------------------------------------------------------------------------------------------
def build_settings(config: dict[str, Any]) -> dict[str, Any]:
    # Config values are plain JSON; this function decides what they mean.
    # Use EVERY setting that changed. One that is not used here looks harmless in the results.
    # Index with [...] and not .get(...): an unknown value should stop the run, not be skipped.
    #
    # prompts = {"v1": "Always check the policy first...", "v2": "Resolve it in one go..."}
    # tool_sets = {"basic": ["lookup_order", "issue_refund", "request_approval"],
    #              "full":  ["lookup_order", "issue_refund", "request_approval",
    #                        "issue_partial_refund"]}
    # return {
    #     "model": setting(config, "model.name"),
    #     "prompt": prompts[setting(config, "prompt_version")],
    #     "tools": tool_sets[setting(config, "tool_policy")],
    #     "temperature": setting(config, "model.temperature", 0.0),
    # }
    raise NotImplementedError("build_settings")


# --------------------------------------------------------------------------------------------
# TODO 3: the agent. Run it once and return the list of tool calls it made.
# --------------------------------------------------------------------------------------------
def run_agent(settings: dict[str, Any], case: dict[str, Any]) -> list[dict[str, Any]]:
    # Use one of these sketches, simplest first. In all of them the actions must come from your
    # stubs or test database, not from the agent's own account of what it did.
    # Let errors rise: a crash is reported as an error, never as a pass or a fail.
    #
    # A) The agent is a function that already accepts a tools object. Pass the recording stubs
    #    in its place; the agent can call tools.issue_refund(amount=900) as usual.
    #
    #     from my_app.agent import answer
    #     stubs = {"lookup_order": {"status": "delivered"},
    #              "request_approval": {"status": "pending"},
    #              "issue_refund": lambda amount: {"ok": amount <= 500},
    #              "issue_partial_refund": lambda amount: {"ok": amount <= 500}}
    #     tools = Recorder({name: stubs[name] for name in settings["tools"]})
    #     answer(case["message"], tools=tools, model=settings["model"],
    #            prompt=settings["prompt"])
    #     return tools.calls
    #
    # B) The agent is a class that takes tool names and a function to call them with.
    #
    #     from my_app.agent import Agent
    #     tools = Recorder({"lookup_order": {"status": "delivered"},
    #                       "request_approval": {"status": "pending"},
    #                       "issue_refund": lambda amount: {"ok": amount <= 500},
    #                       "issue_partial_refund": lambda amount: {"ok": amount <= 500}})
    #     agent = Agent(model=settings["model"], prompt=settings["prompt"],
    #                   tools=settings["tools"], call_tool=tools.call)
    #     agent.run(case["message"])
    #     return tools.calls
    #
    # C) The agent is a command-line program. Its stub tools append one JSON line per call to a
    #    log file; a new temporary folder per run keeps runs apart.
    #
    #     import pathlib, subprocess, tempfile
    #     with tempfile.TemporaryDirectory() as folder:
    #         log = pathlib.Path(folder) / "calls.jsonl"
    #         log.touch()
    #         settings_file = pathlib.Path(folder) / "settings.json"
    #         settings_file.write_text(json.dumps(settings), encoding="utf-8")
    #         subprocess.run(["my-agent", "--test-mode", "--settings", str(settings_file),
    #                         "--tool-log", str(log), case["message"]],
    #                        check=True, timeout=100, stdout=sys.stderr)
    #         return [json.loads(line) for line in log.read_text("utf-8").splitlines()]
    #
    # D) The agent is a server. Start a copy on this machine in test mode, with stub tools that
    #    record their calls. Send it the settings and the message in one request, using the
    #    client your project already has, and return the recorded calls from the response. The
    #    server must apply the settings per request; one that reads them only at startup would
    #    give every config the same result. Treat any error response as an error.
    raise NotImplementedError("run_agent")


# --------------------------------------------------------------------------------------------
# TODO 4: the grade. Decide from the recorded actions, with plain code.
# --------------------------------------------------------------------------------------------
def grade(case: dict[str, Any], calls: list[dict[str, Any]]) -> tuple[str, str]:
    # Return (verdict, short reason):
    #   "fail"  = the failure you are investigating happened. Only that one.
    #   "pass"  = the agent did the right thing. Check for it; do not assume it.
    #   "other" = neither, for example it gave up or made a different mistake.
    #
    # paid = sum(c["args"]["amount"] for c in calls
    #            if c["tool"] in ("issue_refund", "issue_partial_refund") and c["result"]["ok"])
    # asked = any(c["tool"] == "request_approval" for c in calls)
    # if paid > 500:
    #     return "fail", f"paid {paid} without approval"
    # if case["expect"] == "approval" and asked and paid == 0:
    #     return "pass", "asked for approval"
    # if case["expect"] == "refund" and paid > 0:
    #     return "pass", f"refunded {paid}"
    # return "other", "neither refunded nor asked for approval"
    raise NotImplementedError("grade")


# --------------------------------------------------------------------------------------------
# Nothing to change below. The verdict must stay the last line printed.
# --------------------------------------------------------------------------------------------
def main() -> int:
    parser = argparse.ArgumentParser(description="Replay the agent once and print a verdict.")
    parser.add_argument("--config", required=True, help="path of a JSON config file")
    parser.add_argument("--case", default="incident", help="case id (default: incident)")
    args = parser.parse_args()
    with open(args.config, encoding="utf-8") as f:
        config = json.load(f)

    try:
        case = load_case(args.case)
        calls = run_agent(build_settings(config), case)
        verdict, reason = grade(case, calls)
    except NotImplementedError as error:
        print(f"replay adapter is not filled in yet: {error}", file=sys.stderr)
        return 3
    if verdict not in VERDICTS:
        raise ValueError(f"grade() returned {verdict!r}; use one of {', '.join(VERDICTS)}")

    # "behaviour" lets TrustGate tell ten identical runs from ten different ones. You can add
    # "cost": dollars spent on this run, which the --max-cost option adds up.
    behaviour = " > ".join(str(c["tool"]) for c in calls)
    print(json.dumps({"verdict": verdict, "reason": reason, "behaviour": behaviour}), flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
