#!/usr/bin/env python3
"""TrustGate, part 2 of 2: report on a result, apply an approved fix, and guard against a repeat.

Purpose: one step per command.
  report      prints the full markdown report of an investigation.
  apply       writes the proposed fix to a JSON config file, once a person has approved it.
  regression  saves the failing and the repaired config as a regression case.
  check       replays a regression case: the repaired config must pass, the failing one must fail.
Inputs: --result, the JSON file written by trustgate.py (report, apply, regression). --config, the
live JSON config, and --code, the approval code (apply). --case, a saved regression case (check).
Outputs: the report or a short message on stdout; --out (apply, regression) names the file written.
apply edits --config itself when --out is not given, and keeps a .bak copy of what it replaces.
Exit codes: 0 = done, or the check passed. 1 = usage error, or the check failed. 2 = refused, or
the check could not be decided.
Standard library only. No network use of its own: "check" runs the replay command in the case.
"""

import argparse
import contextlib
import hashlib
import json
import math
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

ATTEMPTS = 3  # tries per needed run when replays crash or time out
FIRST_ATTEMPTS = 6  # crashes allowed before any run has completed
MAX_CHECK_RUNS = 15
SECRET = re.compile(
    r"\bsk-[\w-]{16,}|\bgh\w_\w{20,}|\bAKIA\w{16}|\bxox\w-\w+|-----BEGIN [A-Z ]*KEY"
    r'|://[^\s/:@"]*:[^\s/@$"]+@|\bBearer (?=[^"\s]*\d)[\w.~+/-]{12,}', re.I)


class Refused(Exception):
    """The request is understood, but doing it would not be safe (exit 2)."""


# --- Files ---


def load_json(path):
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    except ValueError as error:
        raise ValueError(f"{path} is not valid JSON: {error}") from None
    if not isinstance(data, dict):
        raise ValueError(f"{path} must hold a JSON object")
    return data


def load_result(path):
    result = load_json(path)
    if result.get("schema") != 1 or "status" not in result:
        raise ValueError(f"{path} is not a result file written by trustgate.py")
    return result


def write_json(path, data):
    """Write beside the target, then swap, so a crash can't leave half a file."""
    path = Path(path).resolve()  # so that a symlink stays one
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, draft = tempfile.mkstemp(dir=path.parent, prefix=path.name + ".")  # a new name
    try:
        with open(handle, "w", encoding="utf-8", newline="\n") as file:
            file.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        if path.exists():
            shutil.copymode(path, draft)
        else:  # mkstemp makes a private file: give it the usual permissions
            mask = os.umask(0)
            os.umask(mask)
            os.chmod(draft, 0o666 & ~mask)
        os.replace(draft, path)
    finally:
        Path(draft).unlink(missing_ok=True)


def sha256(value):
    text = json.dumps(value, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode()).hexdigest()


# --- report ---


def show(value, limit=0):
    """A JSON value on one line, with invisible characters escaped so none can hide."""
    text = json.dumps(value, ensure_ascii=False)
    text = "".join(c if c.isprintable() else json.dumps(c)[1:-1] for c in text)
    return text[:limit - 3] + "..." if limit and len(text) > limit else text


def cell(text):
    """Text for one table cell."""
    return " ".join(str(text).split()).replace("|", "\\|")


def sides(change):
    """The old and the new value. A null value is not the same as a setting that is not there."""
    old, new = show(change["old"], 100), show(change["new"], 100)
    return ("(not set)" if change["change"] == "added" else old,
            "(not set)" if change["change"] == "removed" else new)


def evidence(step, release):
    """What a batch without failures shows. The rule of three needs independent runs, so it is not
    used when every run was identical. If the release failed only sometimes, the runs do vary, and
    the chance of so many clean ones without a fix is the better measure."""
    runs, failures = step["runs"], release["failures"]
    if step["distinct"] == 1 and failures < release["runs"]:
        chance = (1 - failures / release["runs"]) ** runs
        chance = f"{chance:.1%}" if chance >= 0.001 else "less than 0.1%"
        return (f"0 failures in {runs} runs. The release failed in {failures} of "
                f"{release['runs']}, so a fix that did nothing would pass all {runs} runs "
                f"{chance} of the time.")
    if step["distinct"] == 1 and (release["distinct"] or 1) == 1:
        return (f"0 failures in {runs} runs, all identical: one behaviour observed {runs} times, "
                "not a failure rate.")
    note = "" if step["distinct"] else ", if the runs are independent of each other"
    return (f"0 failures in {runs} runs. With 95% confidence the failure rate is below about "
            f"{min(1, 3 / runs):.0%}{note}.")


def verdict(step):
    if step["outcome"] == "PASS":
        return "clean so far" if step["phase"] == "search" else "clean"
    if step["outcome"] == "FAIL":
        return "fails"
    return "did not do the job" if step["passes"] < step["runs"] else "undecided"


def report(result):
    reason = cell(result["reason"])
    lines = [f"# TrustGate report: {result['status']}", "",
             reason[:1].upper() + reason[1:] + ".", ""]

    lines += ["## What broke", ""]
    culprit = result["culprit"]
    if culprit:
        together = ", which fail only together" if len(culprit) > 1 else ""
        lines += [f"The smallest set of changes found that reproduces the failure on case "
                  f"{cell(result['case'])}{together}:", "", "```"]
        lines += [f"{c['key']}: " + " -> ".join(sides(c)) for c in culprit]
        lines += ["```"]
        failing = [s for s in result["steps"] if s["outcome"] == "FAIL" and s["reason"]]
        if failing:
            lines += ["", f"The replay described the failure as: {cell(failing[0]['reason'])}"]
    else:
        lines += ["No set of changes can be named from this investigation."]
    lines += ["", f"{len(result['suspects'])} settings differ between baseline and release.", ""]

    lines += ["## How we know", "",
              "| Step | Tested | Changes on | Case | Runs | Failed | Passed | Errors | Result |",
              "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    for s in result["steps"]:
        applied = ", ".join(s["applied"]) or "none"
        tested = "a subset" if s["phase"] == "search" else s["label"]
        row = [s["phase"], tested, applied, s["case"], s["runs"], s["failures"], s["passes"],
               s["errors"], verdict(s)]
        lines += ["| " + " | ".join(map(cell, row)) + " |"]
    lines += ["", f"{result['runs_used']} replays, reported cost {result['cost']:g}. Errors are "
              "replays that crashed or timed out; they are never counted as evidence. Search "
              "batches stop at the first failure on purpose: one failure settles a subset.", ""]

    return "\n".join([*lines, *report_fix(result), *report_limits(result)])


def report_fix(result):
    lines, proposal = ["## Proposed fix", ""], result["proposal"]
    if result["repairs"]:
        lines += ["| Repair | Settings put back | Result | Held-out runs passed (baseline) |",
                  "| --- | --- | --- | --- |"]
        for r in result["repairs"]:
            kind = f"only for {result['segment']}" if r["kind"] == "segment" else r["kind"]
            compared = r["heldout_passes"] is not None and r["heldout_runs"]
            held = (f"{r['heldout_passes']} of {r['heldout_runs']} ({r['baseline_heldout_passes']})"
                    if compared else "-")
            outcome = ("not tested" if not r["tested"] else "works" if r["validated"]
                       else "rejected, still fails" if r["failures"]
                       else "rejected, held-out cases got worse" if compared
                       else "rejected, did not finish the job or its tests")
            row = [kind, ", ".join(r["revert"]), outcome, held]
            lines += ["| " + " | ".join(map(cell, row)) + " |"]
        lines += [""]
    if proposal and not all(r["tested"] for r in result["repairs"]):
        lines += ['Wider repairs are "not tested" because a narrower one passed first.', ""]
    if not proposal:
        return [*lines, "None. No repair passed its tests, so none is offered for approval.", ""]
    who = f"segment {proposal['segment']} only" if proposal["segment"] else "everyone"
    lines += [f"For {who}. Nothing has been changed yet.", "", "```diff"]
    kinds = {c["key"]: c["change"] for c in result["suspects"]}
    for c in proposal["changes"]:
        now = "(not set)" if kinds[c["key"]] == "removed" else f"= {show(c['from'])}"
        after = "(not set)" if c["action"] == "remove" else f"= {show(c['to'])}"
        lines += [f"- {c['key']} {now}", f"+ {c['key']} {after}"]
    lines += ["```", ""]
    tested = [s for s in result["steps"] if s["phase"] == "validate" and s["outcome"] == "PASS"
              and set(s["applied"]).isdisjoint(c["key"] for c in proposal["changes"])]
    if tested:
        lines += [evidence(tested[-1], result["steps"][0]), ""]
    return [*lines, f"Approval code: `{proposal['code']}`. It stands for this exact change. Apply "
            "it only after a person has seen the change and said yes.", ""]


def report_limits(result):
    lines = ["## Limits", "", *(f"- {w}" for w in result["warnings"])]
    baseline = [s for s in result["steps"]
                if (s["phase"], s["label"]) == ("reproduce", "baseline")]
    if baseline and baseline[0]["passes"] < baseline[0]["runs"]:
        lines += [f"- The baseline did the job in only {baseline[0]['passes']} of "
                  f"{baseline[0]['runs']} replays of this case."]
    if result["segment"]:
        lines += [f"- That this case belongs to {result['segment']} was taken as given."]
    if result["culprit"]:
        lines += ['- "Smallest" means no single change can be taken out of the set. Another set '
                  "could also fail, and causes outside these configs were not tested."]
        lines += ["- A setting the replay ignores looks harmless here. Check that every changed "
                  "setting reaches the agent."]
    return "\n".join([*lines, "- The result is only as good as the replay: its pass or fail check, "
                      "and how closely it matches the real setup."]).split("\n")


# --- apply and regression ---


def need_proposal(result):
    if not result.get("proposal"):
        raise Refused("this result has no tested fix")
    return result["proposal"]


def cmd_apply(options):
    proposal = need_proposal(load_result(options.result))
    if proposal["kind"] == "segment":
        overrides = "\n".join(f"  {c['key']} = {show(c['to'])}" for c in proposal["changes"])
        raise Refused("a segment override can't be written to a config file. Once approved, enter "
                      f"this in your flag tool, for segment {proposal['segment']} only:\n"
                      f"{overrides}")
    contents = {k: v for k, v in proposal.items() if k != "code"}
    if not options.code == proposal["code"] == sha256(contents)[:12]:
        raise Refused("the code does not match the proposal in this result, so this is not the "
                      "change that was approved")
    live = Path(options.config).resolve()
    if sha256(load_json(live)) != proposal["fingerprint"]:
        raise Refused(f"{live} has changed since the investigation, so the fix was not tested "
                      "on it. Investigate again with the current config")
    target = Path(options.out or live).resolve()
    backup = None
    if target.exists():
        suffixes = [".bak", *(f".bak{n}" for n in range(1, 1000))]
        backup = next(b for b in (target.with_name(target.name + s) for s in suffixes)
                      if not b.exists())
        shutil.copy2(target, backup)
    write_json(target, proposal["patched"])
    print(f"Wrote the approved fix to {target}." +
          (f" The previous version is in {backup}." if backup else ""))
    return 0


def runs_to_see(rate):
    """Runs that show a failure of this rate at least once, 95% of the time."""
    return 1 if rate >= 1 else math.ceil(math.log(0.05) / math.log(1 - rate))


def cmd_regression(options):
    result = load_result(options.result)
    proposal = need_proposal(result)
    if Path(options.out).resolve() == Path(options.result).resolve():
        raise ValueError("--out would overwrite the result file")
    if Path(options.out).exists() and "failing_config" not in load_json(options.out):
        raise ValueError(f"{options.out} exists and is not a regression case, so it is kept")
    release = result["steps"][0]
    runs = runs_to_see(release["failures"] / release["runs"])
    write_json(options.out, {
        "schema": 1, "case": result["case"], "replay": result["replay"],
        "timeout": result["timeout"], "runs": max(5, min(runs, MAX_CHECK_RUNS)),
        "failing_config": result["release_config"], "repaired_config": proposal["patched"]})
    print(f"Saved {options.out}. Keep the replay script with it, and run check from this folder.")
    return 0


# --- check: replay both configs of a regression case ---


def split_command(command, windows=os.name == "nt"):
    """Split without a shell. On Windows a backslash separates folders."""
    parts = shlex.split(command, posix=not windows)
    return [p.replace('"', "") for p in parts] if windows else parts


def read_replay(stdout, problem=""):
    """What one replay showed. The verdict is None after any problem: that is not evidence."""
    try:
        data = json.loads(stdout.strip().split("\n")[-1])
        verdict = data["verdict"]
    except (IndexError, KeyError, TypeError, ValueError):
        data, verdict = {}, None
    if verdict not in ("pass", "fail", "other"):
        problem = problem or "the last output line held no valid verdict"
    reason = " ".join(str(problem or data.get("reason") or "").split())
    return {"verdict": None if problem else verdict, "reason": SECRET.sub("(hidden)", reason)[:160]}


def kill(process):
    """Stop a replay that is still running, with everything it started."""
    if process.poll() is not None:
        return
    if os.name == "nt":
        stop = ["taskkill", "/T", "/F", "/PID", str(process.pid)]
        subprocess.run(stop, capture_output=True)  # noqa: S603 (fixed command)
    else:
        with contextlib.suppress(OSError):  # it may just have ended
            os.killpg(process.pid, signal.SIGKILL)
    process.wait()


def replay(command, config, case, timeout):
    """Run the replay command once, with a temporary config file."""
    with tempfile.TemporaryDirectory(prefix="trustgate-") as folder:
        path, *files = (Path(folder, name) for name in ("config", "out", "err"))
        path.write_text(json.dumps(config, indent=2), encoding="utf-8")
        args = [a.replace("{config}", str(path)).replace("{case}", case) for a in command]
        with open(files[0], "wb") as out, open(files[1], "wb") as err:
            # No shell: this is the user's own command, already split into arguments.
            process = subprocess.Popen(  # noqa: S603
                args, stdin=subprocess.DEVNULL, stdout=out, stderr=err, start_new_session=True)
            problem = ""
            try:
                if process.wait(timeout):
                    problem = f"exit code {process.returncode}: "
            except subprocess.TimeoutExpired:
                problem = f"timed out after {timeout:g} seconds. "
            finally:
                kill(process)
        out, err = (f.read_text(encoding="utf-8", errors="replace") for f in files)
        return read_replay(out, problem and problem + err.strip()[-120:])


def cmd_check(options):
    saved = load_json(options.case)
    missing = {"case", "replay", "timeout", "runs", "failing_config", "repaired_config"} - {*saved}
    if missing:
        raise ValueError(f"{options.case} is not a regression case, it lacks {sorted(missing)}")
    command, runs = split_command(saved["replay"]), options.runs or saved["runs"]
    program = shutil.which(command[0])
    if not program or runs < 1:
        raise ValueError(f"command not found: {command[0]}" if runs > 0 else "--runs is too small")

    def verdicts(name, enough):
        """Replay until `runs` have completed or a verdict in `enough` settles it."""
        seen, errors = [], 0
        while len(seen) < runs and not enough & {*seen}:
            shown = replay([program, *command[1:]], saved[name], saved["case"], saved["timeout"])
            if shown["verdict"]:
                seen.append(shown["verdict"])
                continue
            errors += 1
            if errors >= (runs * ATTEMPTS - len(seen) if seen else FIRST_ATTEMPTS):
                raise Refused(f"undecided, the replay kept erroring: {shown['reason']}")
        print(f"{name}: {seen.count('fail')} failed, {seen.count('pass')} passed of {len(seen)}")
        return seen

    repaired = verdicts("repaired_config", {"fail", "other"})
    if {*repaired} != {"pass"}:
        problem = "shows the failure again" if "fail" in repaired else "no longer does the job"
        print(f"Check failed: the repaired config {problem}.")
        return 1
    if "fail" not in verdicts("failing_config", {"fail"}):
        print("Check failed: the failing config no longer fails, so this test can't catch the "
              "problem any more. Use more --runs if the failure is rare.")
        return 1
    print("Check passed: the repaired config is clean and the failing config still fails.")
    return 0


# --- Command line ---


def cmd_report(options):
    print(report(load_result(options.result)))
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    for name, run, required, optional in (
            ("report", cmd_report, ["result"], []),
            ("apply", cmd_apply, ["result", "config", "code"], ["out"]),
            ("regression", cmd_regression, ["result", "out"], []),
            ("check", cmd_check, ["case"], [])):
        command = commands.add_parser(name)
        command.set_defaults(run=run)
        for option in required + optional:
            command.add_argument(f"--{option}", required=option in required)
    command.add_argument("--runs", type=int, help="replays per config (default: as saved)")
    try:
        options = parser.parse_args(argv)
        return options.run(options)
    except SystemExit as stop:  # argparse exits 2, which here means "refused"
        return 1 if stop.code else 0
    except Refused as refused:
        print(f"Not done: {refused}", file=sys.stderr)
        return 2
    except (AttributeError, KeyError, TypeError) as error:
        print(f"error: the input file is incomplete or was edited ({error!r})", file=sys.stderr)
        return 1
    except (OSError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, signal.default_int_handler)  # stop a running replay too
    sys.stdout.reconfigure(errors="backslashreplace")
    sys.exit(main())
