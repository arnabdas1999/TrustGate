#!/usr/bin/env python3
"""TrustGate, part 1 of 2: find which config changes make an AI agent fail.

Purpose: replay the agent with some of the changes between two configs, find the smallest set that
reproduces the failure and test the narrowest repair. Configs are never edited.
Inputs: --baseline (worked) and --release (fails), JSON configs. --replay, a command that runs the
agent once on {config} (a temporary file) and {case} (an id), and ends by printing
{"verdict": "pass" | "fail" | "other", "reason": "", "behaviour": "", "cost": 0.01}
--heldout, optional JSON cases to protect: [{"id": "small", "in_segment": false}]
Outputs: a JSON result (--out), a summary on stdout, progress on stderr.
Exit codes: 0 = a tested fix is proposed, 2 = no safe answer, 1 = usage error.
Standard library only. No network use of its own.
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
import time
from pathlib import Path

DEFAULTS = dict(  # None means required
  baseline=None, release=None, replay="", case="incident", heldout="", segment="",
  out="trustgate-result.json", reproduce_runs=10, search_runs=3, confirm_runs=10,
  validate_runs=20, heldout_runs=3, max_runs=240, max_cost=math.inf, timeout=120.0, parallel=1)
ATTEMPTS = 3  # tries per run, if replays crash
FIRST_ATTEMPTS = 6  # crashes before any run completes
MAX_SEARCH_RUNS = 15  # per subset
HELDOUT_SLACK = 1  # runs a repair may lose
MIN_HELDOUT = 0.8  # pass rate the baseline needs
MISSING = object()

# Known formats, or a secret-sounding name with a digit in the value (but not a reference).
SECRET = re.compile(
  r"\bsk-[\w-]{16,}|\bgh\w_\w{20,}|\bAKIA\w{16}|\bxox\w-\w+|-----BEGIN [A-Z ]*KEY"
  r'|://[^\s/:@"]*:[^\s/@$"]+@|\bBearer (?=[^"\s]*\d)[\w.~+/-]{12,}'
  r'|"(?P<name>[^"]*((api|access|private)[-_]?key|secret|password|token))":'
  r'"(?!(vault|env|secrets?|arn)[:/])(?=[^"]*\d)[^"\s$]{8,}"', re.I)


class Stop(Exception):
  """No answer can be given, and why."""
  status = "INCONCLUSIVE"


class NotReproducible(Stop):
  status = "NOT_REPRODUCIBLE"


def canonical(value):
  """One text per JSON value: 1 and true differ."""
  return json.dumps(value, sort_keys=True, separators=(",", ":"))


def sha256(value):
  return hashlib.sha256(canonical(value).encode()).hexdigest()


def check(ok, message):
  if not ok:
    raise ValueError(message)


def load_json(path, kind):
  try:
    data = json.loads(Path(path).read_text(encoding="utf-8-sig"))
  except ValueError as error:
    raise ValueError(f"{path}: {error}") from None
  check(isinstance(data, kind), f"{path} must hold a JSON {kind.__name__}")
  return data


def merge(old, new, choose, path=()):
  """Combine two configs: choose(key, before, after) picks each value that differs.
  Lists are compared as a whole. Nested keys look like "a.b"."""
  result = {}
  for name in {**new, **old}:
    here, before, after = (*path, name), old.get(name, MISSING), new.get(name, MISSING)
    both = name in old and name in new
    a, b = ({} if v is MISSING else v for v in (before, after))
    if isinstance(a, dict) and isinstance(b, dict) and (a or b):
      value = merge(a, b, choose, here) or ({} if both else MISSING)
    elif both and canonical(before) == canonical(after):
      value = after
    else:  # a name that holds a dot is quoted
      key = ".".join(n if re.fullmatch(r"[\w-]+", n) else json.dumps(n) for n in here)
      value = choose(key, before, after)
    if value is not MISSING:
      result[name] = value
  return result


def diff_configs(old, new):
  changes = {}

  def note(key, old, new):
    kind = "added" if old is MISSING else "removed" if new is MISSING else "changed"
    old, new = (None if v is MISSING else v for v in (old, new))
    changes[key] = dict(key=key, old=old, new=new, change=kind)

  merge(old, new, note)
  return changes


def revert(job, keys):
  """The release with these changes undone."""
  return merge(job.old, job.release_config, lambda key, old, new: old if key in keys else new)


def split_command(command, windows=os.name == "nt"):
  """Split without a shell; Windows paths keep their backslashes."""
  parts = shlex.split(command, posix=not windows)
  return [p.replace('"', "") for p in parts] if windows else parts


def read_replay(stdout, problem=""):
  """What one replay showed. After a problem the verdict is None."""
  try:
    data = json.loads(stdout.strip().split("\n")[-1])
    verdict, cost = data["verdict"], float(data.get("cost") or 0)
  except (IndexError, KeyError, TypeError, ValueError):
    data, verdict, cost = {}, None, 0.0
  if verdict not in ("pass", "fail", "other"):
    problem = problem or "no valid verdict on the last output line"
  reason = " ".join(str(problem or data.get("reason") or "").split())
  return dict(
    verdict=None if problem else verdict, behaviour=data.get("behaviour"),
    reason=SECRET.sub("(hidden)", reason)[:160], cost=cost if 0 <= cost < math.inf else 0.0)


def kill(process):
  """Stop a running replay and everything it started."""
  if process.poll() is None and os.name == "nt":
    stop = ["taskkill", "/T", "/F", "/PID", str(process.pid)]
    subprocess.run(stop, capture_output=True)  # noqa: S603
  elif process.poll() is None:
    with contextlib.suppress(OSError):  # just ended
      os.killpg(process.pid, signal.SIGKILL)
  process.wait()


def replay_batch(job, config, case, size):
  """Run the replay `size` times side by side."""
  running, results = [], []
  with tempfile.TemporaryDirectory(prefix="trustgate-") as folder:
    try:
      for i in range(size):
        path, *files = (Path(folder, f"{i}{name}") for name in ("config", "out", "err"))
        path.write_text(json.dumps(config))
        args = [a.replace("{config}", str(path)).replace("{case}", case) for a in job.command]
        with open(files[0], "wb") as out, open(files[1], "wb") as err:
          running.append((files, subprocess.Popen(  # noqa: S603 (no shell)
            args, stdin=subprocess.DEVNULL, stdout=out, stderr=err, start_new_session=True)))
      deadline = time.monotonic() + job.timeout
      for files, process in running:
        problem = f"timed out after {job.timeout:g} seconds. "
        with contextlib.suppress(subprocess.TimeoutExpired):
          code = process.wait(max(0, deadline - time.monotonic()))
          problem = code and f"exit code {code}: "
        out, err = (f.read_text(encoding="utf-8", errors="replace") for f in files)
        results.append(read_replay(out, problem and problem + err.strip()[-120:]))
    finally:
      for _, process in running:
        kill(process)
  return results


def runs_to_see(rate, least=1):
  """Runs that show a failure of this rate 95% of the time: at least `least`, within the cap."""
  runs = 1 if rate >= 1 else math.ceil(math.log(0.05) / math.log(1 - rate))
  return max(least, min(runs, MAX_SEARCH_RUNS))


def ddmin(items, test):
  """Zeller's ddmin: a failing subset that needs each of its items."""
  memo, parts = {}, 2

  def fails(subset):
    memo[subset] = memo.get(subset) or test(subset)
    return memo[subset] == "FAIL"

  while len(items) > 1:
    size = len(items)
    subsets = [items[i * size // parts:(i + 1) * size // parts] for i in range(parts)]
    rests = (tuple(i for i in items if i not in s) for s in subsets)
    if smaller := next(filter(fails, subsets), None):
      items, parts = smaller, 2
    elif smaller := next(filter(fails, rests), None):
      items, parts = smaller, max(parts - 1, 2)
    elif parts < size:
      parts = min(size, parts * 2)
    elif "INCONCLUSIVE" in memo.values():
      raise Stop("the replay kept erroring on some subsets")
    else:
      break
  return items


# `job` holds the options, the inputs and the evidence.


def test(job, phase, label, applied, runs, stop_on=(), case=""):
  """Replay with only the `applied` changes until `runs` complete or a verdict in `stop_on`
  settles it. One failure is FAIL. Crashed runs are retried, never counted."""
  case, seen, errors, blocked, crashing = case or job.case, [], [], "", False
  config = revert(job, set(job.changes) - set(applied))
  while len(seen) < runs and not any(r["verdict"] in stop_on for r in seen):
    left = runs - len(seen)
    crashing = len(errors) >= (ATTEMPTS * runs if seen else FIRST_ATTEMPTS)
    if crashing:
      blocked = f"the replay kept erroring: {errors[0]['reason']}"
    elif (job.runs_used + left > job.max_runs
        or job.cost * (1 + left / max(1, job.runs_used)) > job.max_cost):
      blocked = f"budget used up: {job.runs_used} of {job.max_runs} runs, cost {job.cost:.4g}"
    if blocked:
      break
    for replay in replay_batch(job, config, case, min(left, job.parallel)):
      job.runs_used += 1
      job.cost += replay["cost"]
      (seen if replay["verdict"] else errors).append(replay)

  failures, passes = (sum(r["verdict"] == v for r in seen) for v in ("fail", "pass"))
  # A repair must do the job, not merely avoid the failure.
  clean = not blocked and (passes == len(seen) or phase not in ("validate", "heldout"))
  behaviours = {canonical(r["behaviour"]) for r in seen}
  job.steps.append(dict(
    phase=phase, label=label, applied=list(applied), case=case, runs=len(seen), failures=failures,
    passes=passes, errors=len(errors),
    outcome="FAIL" if failures else "PASS" if clean else "INCONCLUSIVE",
    distinct=len(behaviours) if seen and "null" not in behaviours else None,
    reason=next((r["reason"] for r in seen + errors if r["verdict"] in ("fail", None)), "")))
  print(f"[{phase}] {label}, case {case}: {failures} failed, {passes} passed of {len(seen)} "
    f"({job.runs_used}/{job.max_runs} runs)", file=sys.stderr)
  # A subset or repair that only crashes is set aside. Other undecided tests end the search.
  if blocked and not failures and not (crashing and phase in ("search", "validate")):
    raise Stop(blocked)
  return job.steps[-1]


def find_culprit(job):
  current = tuple(job.changes)
  if not current:
    raise NotReproducible("the two configs are identical")
  release = test(job, "reproduce", "release", current, job.reproduce_runs)
  failures, runs = release["failures"], release["runs"]
  if not failures:
    raise NotReproducible(f"the release failed 0 of {runs} replays. Do they use {{config}} and "
      "{case}? If it is rare, raise --reproduce-runs")
  if test(job, "reproduce", "baseline", (), job.reproduce_runs)["failures"]:
    raise NotReproducible("the baseline fails too, so these changes don't explain it")

  rate = failures / runs
  if rate < 1:
    luck = (1 - rate) ** job.validate_runs
    luck = f"{luck:.1%}" if luck >= 0.001 else "less than 0.1%"
    job.warnings += [f"The failure is flaky: it happened in {failures} of {runs} runs. A fix "
      f"that did nothing would pass all {job.validate_runs} repair runs {luck} of the time."]

  def search(subset):
    label, least = "only " + ", ".join(subset), runs_to_see(rate, job.search_runs)
    return test(job, "search", label, subset, least, ("fail",))["outcome"]

  def confirm(label, subset, rate):
    step = test(job, "confirm", label, subset, runs_to_see(rate, job.confirm_runs))
    return step["failures"], step["runs"]

  for _ in range(4):
    current = ddmin(current, search)
    failed, of = confirm("suspected set", current, rate)
    if not failed:
      raise Stop("the suspected set passed on fresh runs")
    for key in current if len(current) > 1 else ():
      rest = tuple(k for k in current if k != key)
      if confirm(f"without {key}", rest, failed / of)[0]:
        current = rest
        break
    else:
      if rate >= 0.5 and failed / of < rate / 2 and len(current) < len(job.changes):
        job.warnings += [f"The set failed {failed} of {of} runs, the release {failures} of {runs}: "
          "at least one other change probably breaks the agent too."]
      return current
  raise Stop("no set stayed the smallest on fresh runs")


def heldout_passes(job, label, inside, outside):
  """Passed runs, given the changes on inside and outside the segment."""
  return sum(test(job, "heldout", label, inside if case.get("in_segment") else outside,
    job.heldout_runs, case=case["id"])["passes"] for case in job.cases)


def validate(job, fix):
  """Test one repair on the case, then on the held-out cases."""
  keep = [k for k in job.changes if k not in fix["revert"]]
  label = f"{fix['kind']}, revert {', '.join(fix['revert'])}"
  step = test(job, "validate", label, keep, job.validate_runs, ("fail", "other"))
  fix.update(tested=True, runs=step["runs"], failures=step["failures"])
  if step["outcome"] == "PASS":
    # Outside the segment the release stays on.
    outside = job.changes if fix["kind"] == "segment" else keep
    fix["heldout_passes"] = heldout_passes(job, label, keep, outside)
    slack = min(HELDOUT_SLACK, job.heldout_runs - 1)
    fix["validated"] = fix["heldout_passes"] >= fix["baseline_heldout_passes"] - slack


def find_repair(job, culprit):
  """Try repairs narrowest first: undoing one change may be enough."""
  total = len(job.cases) * job.heldout_runs
  base = heldout_passes(job, "baseline", (), ())
  if base < MIN_HELDOUT * total:
    raise Stop(f"the baseline passes only {base} of {total} held-out runs")
  if not total:
    job.warnings += ["No held-out cases given: side effects are unchecked."]
  if job.segment and not any(case.get("in_segment") for case in job.cases):
    job.warnings += [f"No held-out case is in segment {job.segment}: a repair for it is "
      "not tested on other work."]
  groups = [[(k,) for k in culprit], [culprit]][:len(culprit)]
  kinds = ("segment", "targeted")[0 if job.segment else 1:]
  tiers = [(kind, group) for kind in kinds for group in groups]
  if len(culprit) < len(job.changes):
    tiers.append(("full_rollback", [tuple(job.changes)]))
  best, problem = None, "no tested fix was good enough"
  for kind, options in tiers:
    for keys in options:
      if kind == "segment" and any(job.changes[k]["change"] == "added" for k in keys):
        continue  # an override can't remove an added key
      fix = dict(
        kind=kind, revert=keys, validated=False, tested=False, runs=0, failures=0,
        heldout_passes=None, heldout_runs=total, baseline_heldout_passes=base)
      job.repairs.append(fix)
      if not best:
        try:
          validate(job, fix)
        except Stop as stop:
          problem = str(stop)
    passed = (f for f in job.repairs if f["validated"])
    best = best or max(passed, key=lambda f: f["heldout_passes"], default=None)
  if len(culprit) < len(job.changes) and any(
      f["failures"] for f in job.repairs if f["revert"] == culprit):
    job.warnings += ["Undoing the whole set still fails: another change also causes this."]
  if not best:
    raise Stop(problem)
  if best["heldout_passes"] < base:
    job.warnings += [f"The fix passed {best['heldout_passes']} of {total} held-out runs, the "
      f"baseline {base}."]
  proposal = dict(
    kind=best["kind"], segment=job.segment if best["kind"] == "segment" else None,
    changes=[{"key": c["key"], "from": c["new"], "to": c["old"],
      "action": "remove" if c["change"] == "added" else "set"}
      for c in map(job.changes.get, best["revert"])],
    patched=revert(job, best["revert"]), fingerprint=sha256(job.release_config))
  return {**proposal, "code": sha256(proposal)[:12]}


def change_lines(changes):
  """Changes as "key: before -> after". Null is not the same as not set."""
  lines = []
  for c in changes:
    before = "(not set)" if c["change"] == "added" else json.dumps(c["old"])
    after = "(not set)" if c["change"] == "removed" else json.dumps(c["new"])
    lines.append(f"  {c['key']}: {before} -> {after}")
  return lines


def run(job):
  old, new = load_json(job.baseline, dict), load_json(job.release, dict)
  hit = SECRET.search(canonical([old, new, job.replay]))
  check(not hit, f"{hit and hit['name'] or 'a value'} looks like a secret, and results are saved: "
    "use a reference")
  changes = diff_configs(old, new)
  if job.command == "diff" or job.dry_run:
    print("\n".join(change_lines(changes.values()) or ["No differences."]))
  if job.command == "diff":
    return 0

  cases = load_json(job.heldout, list) if job.heldout else []
  ids = {c["id"] for c in cases if isinstance(c, dict) and isinstance(c.get("id"), str)
    and type(c.get("in_segment", False)) is bool}
  check(len(ids - {job.case}) == len(cases),
    '--heldout: cases need a unique "id", not --case, and "in_segment" true or false')
  check("{config}" in job.replay and (not cases or "{case}" in job.replay),
    "--replay needs {config}, and {case} for --heldout")
  check(all(v > 0 for v in vars(job).values() if type(v) in (int, float)), "numbers must be over 0")
  command, out = split_command(job.replay), Path(job.out)
  program = shutil.which(command[0])
  check(program, f"command not found: {command[0]}")
  check(not out.exists() or {"schema", "suspects"} <= {*load_json(out, dict)},
    f"{out} exists and is not a TrustGate result: choose another --out")
  if job.dry_run:
    k, held = len(changes), len(cases) * job.heldout_runs
    most = max(MAX_SEARCH_RUNS, job.search_runs, job.confirm_runs, job.reproduce_runs)
    runs = (k + 1) * (k + 3) * most + (2 * k + 4) * (job.validate_runs + held)
    print(f"{k} changes. Worst case {runs} runs. --max-runs {job.max_runs} is the hard limit; "
      "reaching it gives INCONCLUSIVE.")
    return 0

  job.old, job.changes, job.cases, job.command = old, changes, cases, [program, *command[1:]]
  internal = {*vars(job)} - {"case", "replay", "timeout", "segment"}
  vars(job).update(
    schema=1, status="INCONCLUSIVE", reason="stopped before the end", suspects=[*changes.values()],
    culprit=[], steps=[], repairs=[], proposal=None, release_config=new, warnings=[],
    segment=job.segment or None, runs_used=0, cost=0.0, started_at=time.ctime())

  def save():
    job.finished_at = time.ctime()
    result = {k: v for k, v in vars(job).items() if k not in internal}
    out.write_text(json.dumps(result, indent=2) + "\n")

  save()  # fail now, not after paid runs
  try:
    found = find_culprit(job)
    job.culprit = [changes[key] for key in found]
    job.proposal = find_repair(job, found)
    job.status, job.reason = "FOUND", "a tested fix awaits approval"
  except Stop as stop:
    job.status, job.reason = stop.status, str(stop)
    if job.culprit:
      job.status, job.reason = "FOUND", f"but no fix is proposed: {stop}"
  finally:
    save()

  print(f"Status: {job.status}, {job.reason}")
  if job.culprit:
    print("Smallest set of changes that reproduces the failure:")
    print(*change_lines(job.culprit), sep="\n")
  if fix := job.proposal:
    print(f"Proposed fix for {fix['segment'] or 'everyone'}, not applied yet: put back",
      ", ".join(c["key"] for c in fix["changes"]) + f". Approval code: {fix['code']}")
  for warning in job.warnings:
    print("Warning:", warning)
  print(f"Runs used: {job.runs_used}. Evidence: {out}")
  return 0 if fix else 2


def main(argv=None):
  parser = argparse.ArgumentParser(
    description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
  parser.add_argument("command", choices=["diff", "run"])
  for name, default in DEFAULTS.items():
    parser.add_argument("--" + name.replace("_", "-"), type=type(default or ""), default=default,
      required=default is None)
  parser.add_argument("--dry-run", action="store_true")
  try:
    return run(parser.parse_args(argv))
  except SystemExit as stop:  # a usage error
    return 1 if stop.code else 0
  except (OSError, ValueError) as error:
    print(f"error: {error}", file=sys.stderr)
    return 1
  except KeyboardInterrupt:
    return 130


if __name__ == "__main__":
  signal.signal(signal.SIGTERM, signal.default_int_handler)  # stops replays too
  sys.stdout.reconfigure(errors="replace")
  sys.exit(main())
