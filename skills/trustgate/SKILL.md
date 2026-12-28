---
name: trustgate
description: Finds which change in a release broke an AI agent. Replays the agent on its failing case with subsets of the changed settings (model, prompt, tools, feature flags, config), narrows them to the smallest set that reproduces the failure, tests the narrowest repair, and shows the exact change for a human to approve. Use when the user asks to "find which change broke my agent", "work out why my agent got worse after the release", "find the bad feature flag", "check if I can undo one change instead of rolling everything back", or "add a regression test for this agent failure".
---

# TrustGate

An agent worked, several settings changed, now it misbehaves. Find the smallest set of changes that reproduces the failure by replaying the agent, not by reading the diff and guessing. Then test a repair and let the user decide.

## When to use it

Use it when all three are true:
1. There is a last good config and a broken config, and they differ. The search earns its cost when two or more settings changed.
2. There is a specific failing case (an input, ticket, request or trace).
3. The agent can be replayed somewhere safe, with the config passed in.

Do not use it when:
- **Nothing in the config changed.** Look at the input data, the model provider or an outside service instead.
- **The failure cannot be replayed.** Help the user capture a replayable case first.
- **It is a plain code bug between two commits.** Use `git bisect`. It is faster.
- **The agent never worked.** There is no good config to compare with.

If one does not hold, say which, suggest the better route, and stop.

## Hard rules

These hold even when the user is in a hurry or an incident is live.

1. **Never replay against production.** No real money, customers, emails, tickets or databases. If you cannot tell whether a tool is stubbed, treat it as real and ask.
2. **Never approve for the user.** Apply a change only after the user has seen that exact change and said yes to it. "Just fix it", said earlier, is not that yes.
3. **Never edit the live config during the search.** Every test uses its own temporary config file.
4. **Never swap the model under test.** A cheaper model is a different agent. If the model is one of the changes, each test uses the model its config names. If the replay can only use a simulated or replacement model, tell the user before you start and name it as a main limit in the result.
5. **Never call an inconclusive result an answer.** Do not name a "likely culprit" from a search that did not finish.
6. **Never grade on what the agent says it did.** Grade on recorded actions: tool calls, database rows, files written.
7. **Never print or store secrets.** Leave keys, tokens and passwords out of the config files, and check both files yourself. The replay reads them from its own environment. Do not open `.env` files.

Say "the smallest set of changes that reproduces the failure". Do not say "the root cause".

## Pick a mode

- **Script mode (default).** Needs Python 3.9 or newer, and nothing else. Check with `python3 --version`.
- **Guided mode (fallback).** Use it when Python 3.9 is missing or the user does not want scripts run. You run the same method yourself. Read `references/guided-mode.md` in full now, before step 1.

Tell the user in one line which mode you are using.

**Running the scripts.** Each one stands alone:

| Script | Commands |
| --- | --- |
| `scripts/trustgate.py` | `diff`, `run` |
| `scripts/trustgate_apply.py` | `report`, `apply`, `regression`, `check` |
| `scripts/demo.py` | `--init` |

- Run them unchanged. Do not edit them, retype them or add them to the user's project.
- Run them from the user's project folder. Every relative path below is in that folder, except `scripts/...`, which stands for wherever the script is on this machine.
- On Windows, use `python` or `py -3` if `python3` is not found. Use the same one inside `--replay`.

**One-minute try (script mode only).** A simulated refund agent, with no model calls and no keys. Offer it when the user wants to see how this works before setting up their own replay:

```
python3 scripts/demo.py --init trustgate-demo
python3 scripts/trustgate.py run --baseline trustgate-demo/good.json --release trustgate-demo/bad.json --heldout trustgate-demo/heldout.json --segment high_value_refunds --out trustgate-demo/result.json --replay "python3 trustgate-demo/replay.py --config {config} --case {case}"
```

Then go through the result as in steps 7 and 8. There is nothing to apply: the demo is not connected to a real agent. Say that it is simulated.

## If the failure is happening now

Do this before the search, which can take a while:

1. Record the live values first, without secrets. They are your `bad.json`, and the stopgap may change them.
2. Offer a stopgap: roll the release back, or pause the risky action. Show the exact change and who it affects. Apply it only after a yes. Say that it stops the harm and does not explain it.
3. Suggest checking what was already affected, such as payments sent since the release. Offer to look it up with read-only access.

## Steps

Ask your questions in one message where you can: missing config values, the failing case, held-out cases, the test setup, user groups, and a limit on runs or money. Look in the project first and ask only for what is missing.

### 1. Get the two configs

You need the last good config and the broken one, each as a JSON object of setting names and values. Look in the repo, its git history and deploy records. For flag tools, read `references/flag-tools.md`.

- Use the values the failing request was actually served. They can differ from the defaults.
- Put prompts in as the full text or a version name. The replay script turns names into behaviour.
- Leave secrets out. If the replay needs to know which key to use, put a reference such as `$MY_KEY`. The script stops on some common key formats, but it will miss others, so check the files yourself.

Save them as `trustgate-work/good.json` and `trustgate-work/bad.json`. List the differences for the user and ask if anything else changed, such as code, tools or data:

```
python3 scripts/trustgate.py diff --baseline trustgate-work/good.json --release trustgate-work/bad.json
```

In guided mode, compare the two files yourself and number the changes, as in section 1 of the guide.

### 2. Pin the failing case

Write one sentence each for: the input, what the agent did wrong, and what it should have done. Give the case a short id, such as `refund-900`.

Ask for 3 to 5 **held-out cases** too: similar inputs that worked before and must keep working. Without them, a repair can fix this case and break others unseen. With fewer than 3, go on and say so in the result. You may write synthetic ones if you label them as synthetic.

### 3. Build a safe replay

You need one command that runs the agent once with a given config and case, and prints a verdict from a deterministic check. Read `references/replay-contract.md`, and use `assets/replay_template.py` as a pattern. Reuse the user's test harness if there is one. If not, write `trustgate-work/replay.py` for their agent. Its last output line is:

```
{"verdict": "fail", "reason": "split one refund into two", "behaviour": "refund(450),refund(450)", "cost": 0.0012}
```

`fail` means this failure happened. `pass` means the agent did the right thing. `other` means neither. A crash is an error, never a `fail`.

Before going on, tell the user what the replay touches and what is stubbed.

### 4. Prove the replay works

If these runs call a paid model, get the user's OK first. They count toward the total cost.

1. **Good config:** run it once. Expect `pass`.
2. **Bad config:** run it until it gives `fail`, up to 10 times. If it never does, stop. The case, the config or the test setup does not match what happened. Do not search yet.
3. **Every changed setting:** check that each one really reaches the agent, one by one, as described in `references/replay-contract.md`. The search will clear a setting that the replay ignores, even if it is to blame. Fix the replay, or write the setting down under **"Settings this replay could not test"** for the final message. Never call such a setting cleared. If the replay runs the real agent and the agent's own code never reads the setting, say that: it has no effect in this code, but it may matter somewhere else.

### 5. Estimate the cost and ask

Note the time and cost of one run. Get the list of changes and the worst case, without replaying anything:

```
python3 scripts/trustgate.py run --dry-run --baseline trustgate-work/good.json --release trustgate-work/bad.json --replay "python3 trustgate-work/replay.py --config {config} --case {case}" --case refund-900 --heldout trustgate-work/heldout.json
```

The worst case is much larger than a normal search. In trials, a failure with one cause took about 75 runs, and one with two causes together about 160. The search never goes over `--max-runs` (240 by default). In guided mode, use the estimate in the guide.

Tell the user the likely number of runs, the limit, the time and the money. **Wait for their OK** before spending on model calls. If they set a limit, pass `--max-runs`, or `--max-cost` when the replay reports a cost.

### 6. Run it

```
python3 scripts/trustgate.py run --baseline trustgate-work/good.json --release trustgate-work/bad.json --replay "python3 trustgate-work/replay.py --config {config} --case {case}" --case refund-900 --heldout trustgate-work/heldout.json --out trustgate-work/result.json
```

- Leave out `--heldout` if there are no held-out cases.
- Add `--segment NAME` only if the user's setup can give one group of users a different value. The failing case must be in that group. Mark held-out cases from the group with `"in_segment": true`. If none is marked, no held-out case tests the segment repair.
- Add `--parallel N` only if replays do not share state.
- It can take longer than your shell's time limit. Run it in the background and watch the progress lines.
- `--out` does not replace unrelated files. Choose a new name if it refuses.

In guided mode, follow `references/guided-mode.md` and update the results table after every batch.

### 7. Read the result

| Status | Exit code | What to do |
| --- | --- | --- |
| `FOUND`, with a tested proposal | 0 | Go to step 8 |
| `FOUND`, but no repair passed | 2 | Report the culprit set and what was tried. Do not propose an untested fix |
| `NOT_REPRODUCIBLE` | 2 | Nothing was found. Fix the replay or the case |
| `INCONCLUSIVE` | 2 | Say what stopped it (limit reached, errors) and what would settle it. Name no culprit |
| Usage error | 1 | Fix the command or the files |

`run` prints only a short summary. For the exact change and every test, run `python3 scripts/trustgate_apply.py report --result trustgate-work/result.json`. Read `references/reading-results.md` before you explain the evidence.

Pass every warning on to the user. If one says that another change also causes the failure (a **second cause**), the set is only part of the answer. Say so, and do not present the repair as a full fix.

### 8. Show the exact change and wait

Send **one message**. In guided mode it is the report from section 9 of the guide. In both modes it holds, in this order:
1. The smallest set of changes that reproduces the failure, with the run counts.
2. The exact change: each setting, its value now, its new value, and who it affects.
3. **Settings this replay could not test**, by name, or "none".
4. Other limits: a simulated or replaced model first, then missing or synthetic held-out cases and any warnings.
5. The approval code (script mode).
6. The question: "Do you want me to apply this exact change?"

Then **stop and end your turn**. Go on only when the user says yes to this change. If they want something different, it is untested: test it first, or say plainly that it is untested. The code ties the yes to one exact change. It is not permission. You can read it yourself, so having it proves nothing.

### 9. Apply

- **The live config is a JSON file with the same contents as `bad.json`:** run the command below. It refuses if the config has changed since the investigation, and it keeps a backup. It rewrites the file with standard JSON spacing, so tell the user that a text diff may show more lines than the values that changed.
  ```
  python3 scripts/trustgate_apply.py apply --result trustgate-work/result.json --config LIVE.json --code CODE
  ```
- **A flag tool, or a segment repair:** the script does not write these. Follow `references/flag-tools.md`, or give the user the exact values to enter.
- **Any other config, or guided mode:** read the live values again and check that they still match `bad.json`. If they do not, stop and tell the user. If they do, make a backup and change only the approved settings.
- **A stopgap already changed the live config:** it no longer matches `bad.json`, and `apply` refuses. Show the full difference between what is live now and the tested repair, and get a new yes for that.

### 10. Check again and save a regression case

Read the live config back into a new file. Replay the failing case with it in the safe setup, 5 times, or up to 15 if the failure is flaky. Then replay each held-out case once. If anything fails, say so at once and offer to restore the backup. Restoring is also a change, so ask first.

Then offer to save a regression case. Ask where it should live:

```
python3 scripts/trustgate_apply.py regression --result trustgate-work/result.json --out trustgate-case.json
python3 scripts/trustgate_apply.py check --case trustgate-case.json
```

`check` exits 0 only if the repaired config is clean **and** the failing config still fails, which shows the test can still catch the problem. Exit 1 means the check failed. Exit 2 means it could not decide. `check` needs this skill's script and the user's replay script, so tell the user to keep the replay.

Last, list the work files you made and ask which to keep.

## Stop if you catch yourself thinking this

| Thought | What to do |
| --- | --- |
| "The diff makes it obvious" | Test it. Two harmless changes can fail together |
| "It crashed, so that config is bad" | A crash is an error. Fix the replay and run it again |
| "It passed three times, so it is clean" | Three runs only guide the search. Confirm on fresh runs |
| "They said to fix it, so I can apply it" | They have not seen this exact change yet. Show it and wait |
| "The budget ran out, but it is probably this one" | Report `INCONCLUSIVE` |
| "One replay on production is quick" | Never. Build the safe replay or stop |
| "The agent said it asked for approval" | Check the recorded action |
| "That setting made no difference, so it is cleared" | Only if you checked that it reaches the agent |
