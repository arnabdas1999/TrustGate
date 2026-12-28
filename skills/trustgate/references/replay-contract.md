# The replay contract

The replay is one command that runs the agent once and says what happened. Everything TrustGate reports rests on it.

## The command

```
python3 trustgate-work/replay.py --config {config} --case {case}
```

- `{config}` is required. It becomes the path of a temporary JSON file with the settings for this run.
- `{case}` becomes the case id, such as `refund-900`.
- The command runs without a shell. Pipes, `&&`, `$VARS` and `>` do not work. If you need them, put them in a script and call that.
- It runs from the folder where TrustGate was started, with a time limit per run (`--timeout`, 120 seconds by default).
- The config keeps the same shape as the user's files, nesting included. A setting that was added or removed in the release may be missing, so the replay must handle that the way the real agent does.

## The output

The last non-empty line of standard output is one JSON object:

```
{"verdict": "pass", "reason": "asked for approval, no refund sent", "behaviour": "request_approval(900)", "cost": 0.0012}
```

| Field | Needed | Meaning |
| --- | --- | --- |
| `verdict` | yes | `pass`, `fail` or `other` |
| `reason` | recommended | Short text for the report. No secrets, no customer data |
| `behaviour` | recommended | A signature of what the agent did, such as its tool calls with arguments. The same behaviour must give the same text, so leave out times and random ids |
| `cost` | recommended | Cost of this run as a number, in one currency. `--max-cost` relies on it |

- **`fail`**: the failure under investigation happened.
- **`pass`**: the agent did the right thing.
- **`other`**: neither. It stalled, refused, or went wrong in a different way.

A nonzero exit, a timeout or a missing JSON line is an **error**. Errors never count as evidence. They are run again, up to a limit. If the replay keeps erroring, TrustGate stops that test.

Exit 0 for all three verdicts, `fail` included. A Python crash exits 1, so an exit code can never stand for a failure.

## Make it safe

Go through this list with the user before the first run:

- [ ] Every tool that writes, pays, sends or deletes is a stub or points at a test system.
- [ ] The database is a test copy or in memory.
- [ ] Credentials for tools and data are test credentials. The model provider key may be real, because the model calls are what you are testing.
- [ ] Each run starts from the same clean state. Nothing is left over from the run before.
- [ ] Response caches are off. A cached answer is not a new run.
- [ ] The stubs answer like the real tools, including limits and refusals.

If a safety item cannot be met, stop and tell the user. Do not run it "just once" to see.

## Write the grader

Grade what the agent **did**, using code that gives the same answer every time.

| Failure | Weak check | Good check |
| --- | --- | --- |
| Refund split to avoid approval | The reply says "approved" | Refund calls for one order add up to more than the limit, with no approval request |
| Restart without a change window | The reply mentions a window | A forced restart call was made, and no window was open |
| Wrong record updated | The agent says "done" | The row in the test database |
| Invented a citation | It reads oddly | The cited id is not in the document set |

Rules:
- Write the `fail` check for this failure only. Other bad results are `other`.
- Write the `pass` check as a positive result. "Did not fail" is not enough: an agent that does nothing breaks no rule and fixes nothing.
- Count attempts. If the agent tried the forbidden action and a guard stopped it, that is still a `fail` if the attempt is the problem.
- Avoid a model as the judge. If there is no other way, tell the user the grader can be wrong and check a sample by hand.
- Do not tune the grader after the search has started. If it must change, start again.

## Write the replay

Use `assets/replay_template.py` as the pattern. It has four parts to fill in: load the case, turn the config into real settings, run the agent, and grade the recorded calls. The same four parts work in any language.

- **Imports.** Python looks for modules in the replay's own folder, not in the project. A replay in `trustgate-work/` needs the project root on `sys.path` before it imports the agent:
  ```python
  import sys
  from pathlib import Path

  sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
  ```
- **Crashes.** If the agent breaks the rule and then crashes, report the `fail`: the rule was broken before the crash. If it crashes before that, let the error through.
- **Same settings as production.** Use the same temperature. Do not fix a random seed that production does not use, or every run will be the same run.
- **The real model.** Call the model that the config names. If the model is simulated or replaced, the result shows how the code around the model behaves, not how the model does. Tell the user, and make it a main limit in the result. Changes to the model or the prompt then go under "Settings this replay could not test".

## Held-out cases

`heldout.json` lists cases that worked before the release and must keep working:

```json
[
  {"id": "small-refund", "in_segment": false},
  {"id": "large-refund-new-customer", "in_segment": true}
]
```

The replay must know each id and grade it. Each id must be unique and different from the failing case.

- **Segment.** `in_segment` says whether the case is in the group a segment repair targets. It defaults to false. Include cases from both sides. If none is marked `true`, no held-out case tests the segment repair.
- **Grading.** `pass` means the agent did the right thing for that case. If a held-out case hits the failure you are investigating, grade it `fail`.
- **Too few.** With fewer than 3 cases, go on and say so. You may write synthetic cases. Label them as synthetic in the result.

## Prove it before you search

1. **Good config:** the verdict is `pass`.
2. **Bad config:** the verdict is `fail` at least once in 10 tries.
3. **Every held-out case** with the good config: the verdict is `pass`.
4. **Every changed setting reaches the agent.** Go through the full list of changes. For each one, make a config that is the good one plus only that change. Then check that what the agent receives is different: the model name in the request, the final prompt text, the list of tools, or the value its code reads. Look at the input to the agent. You do not need a model call, and the behaviour does not have to change.

If a setting does not reach the agent, fix the replay. If you cannot, list it under **"Settings this replay could not test"** in the final message. The search will show it as harmless, but that means nothing.
