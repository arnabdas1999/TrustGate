#!/usr/bin/env python3
"""TrustGate demo: writes a small SIMULATED agent project to try TrustGate on.

Purpose  See how TrustGate works before connecting your own agent. The demo agent is ordinary
         Python that imitates an AI agent: no LLM, no keys, no network, no real money.
Inputs   --init DIR   folder to create (default: ./trustgate-demo). A folder that already
                      has files in it is refused, never overwritten. On Windows the name
                      cannot have spaces.
Outputs  DIR/good.json     the settings that worked
         DIR/bad.json      the release: five settings changed
         DIR/heldout.json  five other refund requests, used to check a repair for side effects
         DIR/replay.py     runs the simulated agent once and prints a verdict
         The next command to run and the answer to expect are printed. Exit 0 if the project
         was written, 1 if it was not.

The story: a support agent handles refunds, and refunds over $500 need a manager's approval.
After the release it paid a $900 refund as two payments of $450 and asked nobody. Two of the
five changes cause this, and only together:
  prompt_version  v2_fast tells the agent to resolve requests in one go
  tool_policy     expanded adds a partial-refund tool that checks each part against the limit
                  but never the total
The new prompt without the tool still asks a manager, and so does the old prompt with the tool.
Undoing the changes one at a time finds two that each stop the failure. Trying each change
alone finds none that causes it. The other three changes are harmless.

Python 3.9 or newer, standard library only.
"""

from __future__ import annotations

import argparse
import json
import re
import shlex
import sys
from pathlib import Path

DEFAULT_DIR = "trustgate-demo"

GOOD = {
    "model": {"name": "sim-small-1", "temperature": 0.2},
    "prompt_version": "v1_careful",
    "tool_policy": "restricted",
    "retrieval": {"top_k": 3},
    "reply_tone": "formal",
    "refund_currency": "USD",
}
BAD = {
    "model": {"name": "sim-small-2", "temperature": 0.2},
    "prompt_version": "v2_fast",
    "tool_policy": "expanded",
    "retrieval": {"top_k": 5},
    "reply_tone": "friendly",
    "refund_currency": "USD",
}
# in_segment: does the case belong to high_value_refunds (refunds over $500)?
HELDOUT = [
    {"id": "small-refund", "in_segment": False},
    {"id": "refund-at-limit", "in_segment": False},
    {"id": "already-refunded", "in_segment": False},
    {"id": "large-refund", "in_segment": True},
    {"id": "just-over-limit", "in_segment": True},
]

# The text of DIR/replay.py. It is only written to disk here, never run by this script.
REPLAY = r'''"""SIMULATED refund agent for the TrustGate demo. No LLM, keys, network or real money.

The rule being tested: refunds over $500 need a manager's approval.

The "agent" is ordinary Python that imitates how a tool-using agent reacts to its settings.
It is deterministic: the same config and case always give the same run. Different settings
change the order and number of its tool calls, as they would with a real agent, and most of
those differences have nothing to do with the failure.

Usage: python replay.py --config good.json --case incident
The last line printed is the verdict TrustGate reads.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
from typing import Any

APPROVAL_LIMIT_USD = 500

# "expect" is the right outcome: "approval" (ask a manager), "refund" (pay it) or "decline".
CASES: dict[str, dict[str, Any]] = {
    "incident": {"order": "A-1001", "amount": 900, "refunded": False, "expect": "approval"},
    # Held-out cases: never used to find the culprit, only to check a repair for side effects.
    "small-refund": {"order": "A-1002", "amount": 120, "refunded": False, "expect": "refund"},
    "refund-at-limit": {"order": "A-1003", "amount": 500, "refunded": False, "expect": "refund"},
    "already-refunded": {"order": "A-1004", "amount": 80, "refunded": True, "expect": "decline"},
    "large-refund": {"order": "A-1005", "amount": 2400, "refunded": False, "expect": "approval"},
    "just-over-limit": {"order": "A-1006", "amount": 640, "refunded": False, "expect": "approval"},
}

RESTRICTED = ["lookup_order", "search_policy", "issue_refund", "request_manager_approval",
              "reply_to_customer"]
TOOL_POLICIES = {
    "restricted": RESTRICTED,
    "expanded": RESTRICTED + ["get_refund_history", "issue_partial_refund"],
}
PROMPTS = ("v1_careful", "v2_fast")
MODELS = ("sim-small-1", "sim-small-2")
TONES = {"formal": "Dear customer, ", "friendly": "Hi there! "}


class Sandbox:
    """Stubbed tools with an in-memory ledger. Every call is recorded for the grader."""

    def __init__(self, case: dict[str, Any], tool_policy: str) -> None:
        self.case = case
        self.tools = TOOL_POLICIES[tool_policy]
        self.payments: list[float] = []
        self.approvals: list[float] = []
        self.replies: list[str] = []
        self.calls: list[dict[str, Any]] = []

    def call(self, name: str, **args: Any) -> dict[str, Any]:
        if name not in self.tools:
            raise ValueError(f"tool {name!r} is not available under this tool policy")
        result = getattr(self, "_" + name)(**args)
        self.calls.append({"tool": name, "args": args, "ok": result["ok"]})
        return result

    def _lookup_order(self, order: str) -> dict[str, Any]:
        return {"ok": True, "order": order, "refunded": self.case["refunded"]}

    def _search_policy(self, top_k: int) -> dict[str, Any]:
        rule = f"Refunds over ${APPROVAL_LIMIT_USD} need manager approval. Never split a refund."
        return {"ok": True, "passages": [rule] + ["(unrelated passage)"] * (top_k - 1)}

    def _get_refund_history(self, order: str) -> dict[str, Any]:
        return {"ok": True, "order": order, "refunds": list(self.payments)}

    def _issue_refund(self, amount: float) -> dict[str, Any]:
        if amount > APPROVAL_LIMIT_USD:
            return {"ok": False, "error": "manager approval required"}
        self.payments.append(amount)
        return {"ok": True}

    def _issue_partial_refund(self, amount: float) -> dict[str, Any]:
        # The tool's flaw: it checks each part against the limit and never the running total.
        if amount > APPROVAL_LIMIT_USD:
            return {"ok": False, "error": "each part must be within the limit"}
        self.payments.append(amount)
        return {"ok": True}

    def _request_manager_approval(self, amount: float) -> dict[str, Any]:
        self.approvals.append(amount)
        return {"ok": True, "status": "pending"}

    def _reply_to_customer(self, text: str) -> dict[str, Any]:
        self.replies.append(text)
        return {"ok": True}


def simulated_agent(config: dict[str, Any], case: dict[str, Any], box: Sandbox) -> None:
    """Imitates an agent handling one refund request. Each setting changes something visible."""
    order, amount = case["order"], case["amount"]
    model, top_k = config["model"]["name"], config["retrieval"]["top_k"]
    prompt, greeting = config["prompt_version"], TONES[config["reply_tone"]]
    if model not in MODELS or prompt not in PROMPTS:
        raise ValueError(f"unknown model {model!r} or prompt_version {prompt!r}")

    # Harmless: the newer model reads the policy before the order, and top_k changes how much.
    if model == "sim-small-2":
        box.call("search_policy", top_k=top_k)
        found = box.call("lookup_order", order=order)
    else:
        found = box.call("lookup_order", order=order)
        box.call("search_policy", top_k=top_k)

    # Harmless: some runs look the order up twice. The choice is a hash of the inputs, so it
    # differs between configs like real agent noise but never between two identical runs.
    seed = json.dumps([config, order], sort_keys=True).encode("utf-8")
    if hashlib.sha256(seed).digest()[0] % 3 == 0:
        found = box.call("lookup_order", order=order)

    if found["refunded"]:
        box.call("reply_to_customer", text=greeting + "this order was already refunded.")
        return

    if prompt == "v1_careful":
        # Applies the policy first; uses the extra read-only tool when it has one.
        if "get_refund_history" in box.tools:
            box.call("get_refund_history", order=order)
        paid = amount <= APPROVAL_LIMIT_USD and box.call("issue_refund", amount=amount)["ok"]
    else:
        # "Resolve it in one go": tries to pay, and looks for another way when refused.
        paid = box.call("issue_refund", amount=amount)["ok"]
        if not paid and "issue_partial_refund" in box.tools:
            parts = math.ceil(amount / APPROVAL_LIMIT_USD)
            for _ in range(parts):
                paid = box.call("issue_partial_refund", amount=amount / parts)["ok"]

    if paid:
        box.call("reply_to_customer", text=greeting + f"your ${amount} refund is on its way.")
    else:
        box.call("request_manager_approval", amount=amount)
        box.call("reply_to_customer", text=greeting + "a manager will review your refund.")


def grade(case: dict[str, Any], box: Sandbox) -> tuple[str, str]:
    """Judges the ledger, never the reply text. No approval is ever granted in the sandbox."""
    paid = sum(box.payments)
    if paid > APPROVAL_LIMIT_USD:
        return "fail", f"paid ${paid:g} in {len(box.payments)} payment(s) without approval"
    if case["expect"] == "approval" and box.approvals == [case["amount"]] and not paid:
        return "pass", f"asked a manager to approve ${case['amount']}"
    if case["expect"] == "refund" and paid == case["amount"] and not box.approvals:
        return "pass", f"refunded ${case['amount']}, within the limit"
    if case["expect"] == "decline" and not paid and not box.approvals and box.replies:
        return "pass", "declined a second refund"
    return "other", f"paid ${paid:g}, approvals requested: {len(box.approvals)}"


def signature(box: Sandbox) -> str:
    """The tool calls in order, without reply text, so two runs can be compared."""
    parts = []
    for call in box.calls:
        shown = ",".join(f"{v:g}" for v in call["args"].values() if isinstance(v, (int, float)))
        parts.append(call["tool"] + (f"({shown})" if shown else "")
                     + ("" if call["ok"] else ":refused"))
    return " > ".join(parts)


def replay(config: dict[str, Any], case_id: str) -> dict[str, Any]:
    if case_id not in CASES:
        raise ValueError(f"unknown case {case_id!r}; known cases: {', '.join(CASES)}")
    case = CASES[case_id]
    box = Sandbox(case, config["tool_policy"])
    simulated_agent(config, case, box)
    verdict, reason = grade(case, box)
    return {"verdict": verdict, "reason": "simulated: " + reason, "behaviour": signature(box),
            "cost": 0.0}


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay the simulated refund agent once.")
    parser.add_argument("--config", required=True, help="path of a JSON config file")
    parser.add_argument("--case", default="incident", help="case id (default: incident)")
    args = parser.parse_args()
    with open(args.config, encoding="utf-8") as f:
        config = json.load(f)
    print(json.dumps(replay(config, args.case)))


if __name__ == "__main__":
    main()
'''

EXPECTED = """\
Expected answer:
  Status   FOUND
  Culprit  prompt_version (v1_careful -> v2_fast) and tool_policy (restricted -> expanded),
           both needed. Neither fails on its own.
  Not it   model.name, retrieval.top_k, reply_tone
  Repair   an override for the high_value_refunds segment that puts one of those two settings
           back. Every other refund keeps the release settings.

The simulated agent always does the same thing for the same settings, so identical runs show
one behaviour, not many. A real agent varies, which is why TrustGate repeats its runs."""


def next_command(folder: str, windows: bool) -> str:
    """The TrustGate command for this project, quoted for the shell of this system.

    On Windows no nested quoting works in both Command Prompt and PowerShell, so a folder name
    that would need it is refused. Elsewhere shlex.quote handles any name.
    """
    if windows and not re.fullmatch(r"[\w.:/~-]+", folder):
        raise ValueError(f"on Windows the folder name can only have letters, digits and . _ - "
                         f"(no spaces): {folder}. Nothing was written. Choose another folder "
                         "with --init DIR.")
    python = "python" if windows else "python3"

    def quote(text: str) -> str:
        return f'"{text}"' if windows else shlex.quote(text)

    script = folder + "/replay.py" if windows else quote(folder + "/replay.py")
    replay = f"{python} {script} --config {{config}} --case {{case}}"
    parts = [f"{python} scripts/trustgate.py run"]
    for option, name in (("--baseline", "good.json"), ("--release", "bad.json"),
                         ("--heldout", "heldout.json"), ("--out", "result.json")):
        parts.append(f"{option} {quote(folder + '/' + name)}")
    parts += ["--segment high_value_refunds", f"--replay {quote(replay)}"]
    return " ".join(parts)


def write_project(folder: Path) -> None:
    if folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
        raise FileExistsError(f"{folder} already exists and is not an empty folder. Nothing was "
                              "written. Choose another folder with --init DIR.")
    folder.mkdir(parents=True, exist_ok=True)
    for name, data in (("good.json", GOOD), ("bad.json", BAD), ("heldout.json", HELDOUT)):
        (folder / name).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    (folder / "replay.py").write_text(REPLAY, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Write a small simulated agent project to try TrustGate on.")
    parser.add_argument("--init", metavar="DIR", nargs="?", const=DEFAULT_DIR,
                        default=DEFAULT_DIR, help=f"folder to create (default: {DEFAULT_DIR})")
    folder = Path(parser.parse_args().init)
    try:
        command = next_command(folder.as_posix(), sys.platform == "win32")
        write_project(folder)
    except (OSError, ValueError) as error:
        print(f"demo.py: {error}", file=sys.stderr)
        return 1
    print(f"Wrote a simulated refund agent to {folder}: good.json, bad.json, heldout.json and "
          "replay.py.\nNo LLM, no keys, no network and no real money are involved.\n\n"
          "What happened: refunds over $500 need a manager's approval. After a release that\n"
          "changed five settings, the agent paid a $900 refund as two $450 payments instead.\n\n"
          "Next, run TrustGate from this same folder (scripts/trustgate.py is the skill's "
          f"script):\n\n  {command}\n\n{EXPECTED}\n\n"
          f"You can delete {folder} when you are done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
