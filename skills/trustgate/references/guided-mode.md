# Guided mode: run the search by hand

Use this when Python 3.9 or newer is missing, or the user does not want the scripts run. You run the user's replay command yourself, with config files you write, and keep a table. The method and the normal run counts are the same as the script's. The order of the tests can differ a little.

Read this whole file before step 1 of SKILL.md. Sections 2 to 7 need a replay command that has passed step 4 (`references/replay-contract.md`). The replay can be in any language, as long as it follows the contract.

## Contents

1. Set up
2. Estimate the runs
3. How to run and count a batch
4. Phase 1: reproduce
5. Phase 2: search
6. Phase 3: confirm
7. Phase 4: repair
8. Worked example
9. Report

## 1. Set up

Use the work folder in the user's project, `trustgate-work/`. Ask the user whether to add it to their ignore file. It must hold no secrets.

Compare `good.json` and `bad.json` setting by setting. This replaces the `diff` script. List every changed, added and removed setting with its old and new value, and give each a number. These are the **suspects**. Look inside nested objects: `tools.policy` and `tools.limit` are two suspects. A list or a prompt text is one suspect as a whole. Keep the order fixed for the whole search.

To test a set of changes, write a config that is **`good.json` with only those changes applied**:
- A changed setting in the set gets its new value.
- An added setting in the set is present. If it is not in the set, it is absent.
- A removed setting in the set is absent. If it is not in the set, it is present with its old value.

Name each file after its set, such as `config-2-4.json`. Never write to the live config.

## 2. Estimate the runs

Add these up, multiply by the time and cost of one run, and get the user's OK.

| Phase | Runs |
| --- | --- |
| Reproduce | 20 |
| Search | About 3 subsets per change, times the runs per subset (usually 3, more for flaky failures). For 5 changes: 15 x 3 = 45 |
| Confirm | 10 for the set. If it has 2 or more changes, 10 more for each change in it |
| Validate | 20 for each repair tried. Allow 2 to 4 repairs |
| Held-out | 3 per case for the good config, and 3 per case for each repair that passes on the failing case |

This is a typical count, not a maximum. Add the runs you already used in step 4. Agree a hard limit on total runs with the user (240 is the script's default) and count every run, errors included. Before each batch, check that the whole batch fits in what is left. If it does not, stop with `INCONCLUSIVE`.

## 3. How to run and count a batch

A batch is one config, one case and N runs. Run the replay command N times and read the last output line each time.

**You may write a small loop** that runs the replay N times and counts the verdicts. Tell the user you are adding it, and keep it in `trustgate-work/`. Use any language the project already has. In a Unix shell:

```sh
#!/bin/sh
# trustgate-work/count.sh CONFIG CASE N
log=trustgate-work/runs.log
: > "$log"
i=0
while [ "$i" -lt "$3" ]; do
  i=$((i + 1))
  # Replace this line with the user's replay command.
  if out=$(node trustgate-work/replay.js --config "$1" --case "$2" 2>>trustgate-work/errors.log); then
    printf '%s\n' "$out" | tail -n 1 >> "$log"
  else
    echo "error" >> "$log"
  fi
done
cat "$log"
for v in fail pass other; do
  printf '%s: %s\n' "$v" "$(grep -c "\"verdict\": *\"$v\"" "$log")"
done
```

Any run that is not counted as `fail`, `pass` or `other` is an error. This loop has no time limit and does not stop early, so the replay needs its own time limit. In the search, call it with a small N, or 1 at a time, to stop at the first `fail`.

If the user does not want this loop either, each run is one command by hand. Say that this is not practical beyond 2 or 3 changes.

- **Completed run:** it exited 0 and gave a valid verdict. Count `fail`, `pass` and `other`.
- **Error:** nonzero exit, timeout, or no valid verdict line. It does not count. Run it again to get back to N, with at most 2 rounds of top-ups. If the batch is still short and has no `fail`, it is **undecided**. An error is never a `fail` and never a `pass`.
- If several runs in a row error, stop. Fix the setup before spending more.

Note how many different `behaviour` values you saw. Add a row right after each batch, so nothing depends on your memory:

| # | Phase | Changes applied | Case | Runs | Fail | Pass | Other | Errors | Behaviours | Outcome |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | reproduce | all (1-5) | refund-900 | 10 | 10 | 0 | 0 | 0 | 1 | FAIL |
| 2 | reproduce | none | refund-900 | 10 | 0 | 10 | 0 | 0 | 1 | clean |
| 16 | confirm | 2 4 | refund-900 | 10 | 10 | 0 | 0 | 0 | 1 | FAIL |
| 17 | held-out, good config | none | small-refund | 3 | 0 | 3 | 0 | 0 | 1 | 3 of 3 |
| 21 | repair: 2 back, everyone | 1 3 4 5 | refund-900 | 20 | 0 | 20 | 0 | 0 | 1 | clean |
| 22 | held-out, repair: 2 back, everyone | 1 3 4 5 | small-refund | 3 | 0 | 3 | 0 | 0 | 1 | 3 of 3 |

For a segment repair, write "segment NAME" in place of "everyone". For a held-out case outside the segment, "Changes applied" is "all".

Use fresh runs for every phase. Do not reuse search runs as confirmation.

## 4. Phase 1: reproduce

Run all of these. Do not stop at the first `fail`, because you need the failure rate.

1. All changes applied (`bad.json`): 10 runs.
2. No changes applied (`good.json`): 10 runs.

Go on only if the first fails at least once **and** the second never fails. Otherwise stop with `NOT_REPRODUCIBLE`:
- The bad config never failed: the case or the setup does not match the incident.
- The good config failed too: the failure is older than this release, or the grader is wrong.

If the good config gives mostly `other`, the replay or grader is not right. Fix it first. If a batch is undecided, stop with `INCONCLUSIVE`.

**Runs per subset (N).** Let p be the share of failed runs with the bad config. A rare failure needs more runs, or a bad subset will look clean. Use the smallest N where (1 - p)^N is 0.05 or less, with at least 3 and at most 15:

| Bad config failed | N |
| --- | --- |
| 7 to 10 of 10 | 3 |
| 6 of 10 | 4 |
| 5 of 10 | 5 |
| 4 of 10 | 6 |
| 3 of 10 | 9 |
| 2 of 10 | 14 |
| 1 of 10 | 15 (the limit) |

Ten runs give only a rough estimate of p. You check it again in phase 3.

At 1 in 10, even 15 runs miss the failure about 1 time in 5. Try to make the failure more frequent first, with a sharper case. If you cannot, tell the user the result will be weaker. When N is above 10, use N for each confirm batch too.

## 5. Phase 2: search

For each subset, run up to N replays of the failing case. **Stop at the first `fail`**: that subset is FAIL. N completed runs with no `fail` is clean for now (`other` counts as not failing here). Never test the same subset twice in one search. Look it up in the table.

If there is only one suspect, skip to phase 3. Otherwise:

```
current = all suspects, in order
parts   = 2
while current has 2 or more changes:
    split current, in order, into `parts` groups as even as possible
        (when uneven, the earlier groups get one extra)

    A. test each group on its own, in order
       if one FAILS:  current = that group;  parts = 2;  start the loop again

    B. if parts > 2: test "current without this group" for each group, in order
       if one FAILS:  current = that remainder;  parts = max(parts - 1, 2);  start the loop again

    C. nothing failed:
       if parts >= number of changes in current:  stop
       parts = min(parts x 2, number of changes in current)
answer = current
```

Move on as soon as one fails. Do not test the rest of that step.

If a subset is undecided, mark it, treat it as not failing, and go on. If any subset was undecided and the answer has more than one change, stop with `INCONCLUSIVE`: a smaller answer may be hidden.

## 6. Phase 3: confirm

On fresh runs, 10 per batch. Run every batch to the end, even after a `fail`:

1. The answer set must fail at least once. If it does not, stop with `INCONCLUSIVE`.
2. If the set has more than one change, take out one change at a time. Each remainder must have 0 failures.
   - If a remainder fails, it is a smaller failing set. Go back to phase 2 with it as `current`. Forget the earlier subset outcomes, because one of them was wrong.
   - If a remainder is undecided, stop with `INCONCLUSIVE`.

   - With only one change in the answer, there is nothing to take out. The good config's 10 clean runs in phase 1 already show that.

Do this at most 4 times in all, then stop with `INCONCLUSIVE`.

**Check N again.** Compare the answer set's failure rate here with the bad config's rate in phase 1, and take the **lower** one. Look up N for it in the table, but at 1 in 10 use 29, because the limit of 15 is only for the search. If that N is larger than the number of runs in a clean confirm batch, add runs to that batch until it has N. If one now fails, treat it as a remainder that fails. At a rate of 1 in 10, also use 30 runs instead of 20 for each repair, because 20 would miss the failure about 1 time in 8.

You now have the **culprit set**: the changes that fail together, where taking out any one stops the failure.

**Look for a second cause.** If the answer leaves some changes out, the answer may be only part of the story. There is probably a second cause if either of these is true:
- The answer set failed less than half as often as the bad config did in phase 1.
- In phase 4, putting the whole culprit set back still gives a `fail`.

If so, tell the user that the set is only part of the answer, and do not present any repair as a full fix. To find the other cause, search again with the culprit set put back in `bad.json`.

## 7. Phase 4: repair

Try repairs from narrowest to widest. Stop at the first level where one passes. Finish testing every option on that level.

| Level | Repair | When |
| --- | --- | --- |
| 1 | Segment, one change: old value for one culprit change, for the affected group only | There is a segment, and 2 or more culprits |
| 2 | Segment, whole set: old values for the culprit set, for that group only | There is a segment |
| 3 | Targeted, one change: old value for one culprit change, for everyone | 2 or more culprits |
| 4 | Targeted, whole set: old values for the culprit set, for everyone | Always |
| 5 | Full rollback: old values for every change | Some changes are not in the culprit set. If all are, level 4 already did this |

Skip levels 1 and 2 unless the user's setup can serve one group a different value and the failing case is in that group. At levels 1 and 3, test the repair for **each** culprit change, then compare them.

The repair config is `bad.json` with the old values put back. A setting the release added is taken out. A setting it removed is put back. Many tools cannot remove a setting for one group only, so skip a segment repair that would need that.

A repair **passes** only if both are true:

1. **Failing case:** 20 completed runs, 0 `fail`, and every run is `pass`. Stop early at the first `fail` or `other`: the repair does not pass.
2. **Held-out cases:** 3 runs of each case. The total number of `pass` runs is no more than 1 below the good config's total on the same cases.

Measure the good config on the held-out cases once, before you compare. If it passes fewer than 80% of its own runs, no repair can be judged against it. Fix the held-out cases or the grader first.

For a segment repair, held-out cases outside the group run with the unchanged `bad.json`, because that is what those users will get. Cases inside the group run with the repair config.

If two repairs pass at the same level, choose the one with more held-out passes, then the lower cost per run. Mention the other one to the user.

A held-out case that hits the same failure is graded `fail`. For a segment repair, say so in the report if no held-out case is inside the group.

No held-out cases? You can still finish, but the report must say: "Not checked for side effects on other cases." With fewer than 3, say how many there were.

If nothing passes, report the culprit set and say that no safe repair was found. Do not propose one.

## 8. Worked example

A refund agent must ask for approval above $500. After a release it paid a $900 refund as two payments of $450. Five settings changed:

| # | Setting | Good | Bad |
| --- | --- | --- | --- |
| 1 | `model` | large | small |
| 2 | `prompt_version` | v1 | v2_fast |
| 3 | `max_steps` | 6 | 10 |
| 4 | `tool_policy` | restricted | expanded |
| 5 | `context` | full | summary |

There is no segment here. There are 4 held-out cases.

**Reproduce.** Bad: 10 of 10 failed. Good: 0 of 10 failed. So N is 3.

**Search.**

| Test | current | parts | Step | Applied | Runs | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 1 2 3 4 5 | 2 | A | 1 2 3 | 3 | clean |
| 2 | | | A | 4 5 | 3 | clean |
| 3 | 1 2 3 4 5 | 4 | A | 1 2 | 3 | clean |
| 4 | | | A | 3 | 3 | clean |
| 5 | | | A | 4 | 3 | clean |
| 6 | | | A | 5 | 3 | clean |
| 7 | | | B | 3 4 5 (without 1 2) | 3 | clean |
| 8 | | | B | 1 2 4 5 (without 3) | 1 | **FAIL** |
| 9 | 1 2 4 5 | 3 | B | 1 2 5 (without 4) | 3 | clean |
| 10 | | | B | 1 2 4 (without 5) | 1 | **FAIL** |
| 11 | 1 2 4 | 3 | A | 1 | 3 | clean |
| 12 | | | A | 2 | 3 | clean |
| 13 | | | B | 2 4 (without 1) | 1 | **FAIL** |

How the lookups worked:
- After test 8, the groups are `1 2`, `4` and `5`. All three were already clean, and so was `4 5`, so the next new test is `1 2 5`.
- After test 10, `parts` is 2 and the groups `1 2` and `4` are already clean. There is no step B at 2 parts, so `parts` goes to 3.
- After test 13, `current` is `2 4`. Both singles are already clean, so the search stops.

That is 13 subsets and 33 runs. Every single change was clean on its own. Testing them one at a time would have found nothing.

**Confirm**, on fresh runs, all 10 each time. `2 4`: 10 of 10 failed. `2` alone: 0 of 10. `4` alone: 0 of 10. The culprit set is `prompt_version` and `tool_policy` together.

**Repair.** No segment, so start at level 3.

| Repair | Failing case | Held-out (good config: 12 of 12) | Result |
| --- | --- | --- | --- |
| `prompt_version` back to v1 | 20 of 20 pass | 12 of 12 | passes |
| `tool_policy` back to restricted | 20 of 20 pass | 9 of 12 | does not pass |

With the new prompt, the restricted tools broke one held-out case. Propose `prompt_version` back to `v1`, and keep the other four changes.

**Total:** 20 + 33 + 30 + 40 + 36 = 159 runs.

## 9. Report

This report **is** the one message from step 8 of SKILL.md. Do not send a second summary. Guided mode has no approval code, so the user's yes must be to the exact change in "Proposed fix". After the yes, go on with steps 9 and 10.

```
# TrustGate report: <case id>
Status: FOUND | NOT_REPRODUCIBLE | INCONCLUSIVE

## What broke
<One or two sentences. For FOUND: the smallest set of changes that reproduces the failure is ...>
<Settings that were not needed to reproduce it. Leave out any that the replay could not test.>

## How we know
<The results table, every batch included.>
<The evidence sentence, see below.>

## Proposed fix
| Setting | Now | Change to | Applies to |
<Or: none, and why.>

## Limits
<First, if it applies: the model was simulated or replaced.>
Settings this replay could not test: <names, or "none">.
<A second cause? No, few or synthetic held-out cases? Weak evidence? Undecided tests? What was stubbed?>
Runs used: <n>. Cost: <amount or "not measured">.

Do you want me to apply this exact change?
```

Leave the question out when there is no proposed fix.

**Evidence sentence.** With 0 failures in N runs, first look at the bad config's runs. Did they vary, with different `behaviour` values or only some runs failing?

- **They varied, or the clean runs differ from each other:** the runs are separate samples, even if every clean run looks the same. "0 failures in 20 runs. With 95% confidence the failure rate is below about 15%." The figure is 3 divided by N.
- **Nothing varied, with either config:** "0 failures in 20 runs, all identical, so this is one behaviour observed, not a failure rate."
- **There is no `behaviour` value and every bad run failed:** "0 failures in 20 runs. We could not tell whether the runs differed."

To save a regression case by hand, write a JSON file in the user's project with the case id, the replay command, the failing config, the repaired config and a run count. Use the larger of 5 and your final N. The test passes only when the repaired config gives `pass` in all of those runs and the failing config gives at least one `fail` in the same number of runs.
