# Reading the results

For explaining a result to the user without claiming more than it shows.

## Status

| Status | It means | It does not mean |
| --- | --- | --- |
| `FOUND` | This set of changes reproduces the failure, and taking out any one of them stopped it in the tests | That it is the only cause, or that a repair passed. Check for a proposal |
| `NOT_REPRODUCIBLE` | The bad config never failed, or the good config failed too | That the agent is fine |
| `INCONCLUSIVE` | The tests could not decide, because of a limit, errors or mixed evidence | That there is a likely answer you may name |

`scripts/trustgate.py run` exits with 0 only for `FOUND` with a tested proposal, 2 when there is no safe answer, and 1 for a usage error.

## The full report

```
python3 scripts/trustgate_apply.py report --result trustgate-work/result.json
```

It has four parts: What broke, How we know (every test), Proposed fix (the exact change and its approval code) and Limits. Show the Limits part to the user every time.

## The result file

| Field | Use |
| --- | --- |
| `status`, `reason` | Start here. Quote the reason when there is no answer |
| `suspects` | Everything that changed |
| `culprit` | The smallest failing set. Two or more entries mean they fail **together** |
| `steps` | Every batch: phase, changes applied, runs, failures, passes, errors |
| `repairs` | Each option, with `tested` and `validated`. An option with `tested: false` is unknown. Do not recommend it. If two options are `validated`, tell the user about both. Only the proposal has an approval code |
| `proposal` | The change to approve, or `null` |
| `warnings` | Weak points. Pass them all on to the user. See below |
| `runs_used`, `cost` | What it took. The cost is only what the replay reported |

A setting that is missing from one config is shown as `(not set)`.

The file contains the full failing and repaired configs. Treat it with the same care as the config itself.

## Warnings

| Warning about | Tell the user |
| --- | --- |
| A second cause ("another change also causes this", or "at least one other change probably breaks the agent too") | The set found is **only part of the answer**. Other changes in the release can also cause the failure. Do not call the repair a full fix |
| A flaky failure | How often the bad config failed, and that a repair that does nothing could still look clean by luck |
| No held-out cases | Side effects are unchecked |
| No held-out case in the segment | The segment repair was not tested on any other case from that group |
| A repair that scored below the baseline | It passed, but one held-out run was worse than before the release. Name the case and offer more `--heldout-runs` |

The script cannot see two limits, so add them yourself: a simulated or replaced model, and **settings this replay could not test**. A setting that the replay ignores looks harmless in every row.

## The steps

- **reproduce:** the bad config fails and the good one does not.
- **search:** few runs per subset. A clean row is a hint, not proof.
- **confirm:** fresh runs on the answer, and on the answer with each change taken out. This is the evidence to quote. When the answer is one change, there is no row with it taken out. The baseline runs in **reproduce** show that.
- **validate:** the repair on the failing case. Every run must be a real `pass`.
- **heldout:** the repair on other cases, compared with the good config.

Completed runs that are neither failures nor passes were `other`. If there are many, the agent often did neither the right nor the wrong thing. Tell the user. `errors` are not evidence. Many errors mean the setup needs work, even if the search finished.

## How strong is "0 failures"?

| Runs with 0 failures, runs differ | Failure rate is below about (95% confidence) |
| --- | --- |
| 10 | 30% |
| 20 | 15% |
| 60 | 5% |
| 100 | 3% |

The rule is 3 divided by the number of runs. It needs runs that can differ, so look at the bad config's runs too:

- **The bad config varied** (some runs failed and some did not, or `distinct` is above 1): the clean runs are separate samples. They are real evidence even if they all look the same, and you can use the table. If the bad config failed only sometimes, the report gives a clearer number: how often a fix that did nothing would pass every run.
- **Nothing varied, with either config:** 20 runs are one behaviour seen 20 times. Give no percentage.

If the user needs more certainty, offer more runs with `--validate-runs`.

## Say this, not that

| Say | Not |
| --- | --- |
| "The smallest set of changes that reproduces the failure is X and Y together" | "The root cause is X" |
| "0 failures in 20 runs" | "Fixed for good" |
| "Held-out cases passed 12 of 12 runs, the same as before the release" | "No side effects" |
| "No held-out cases were given, so side effects are unchecked" | Nothing at all |
| "The search ran out of runs, so there is no answer yet" | "It is probably X" |

"Smallest" means that no single change can be taken out of the set. There can be another failing set in the same release. To look for it, or if the failure comes back after the repair, run the search again with the repaired config as the bad one.

## Common problems

| What you see | Try |
| --- | --- |
| Bad config never fails | Use the exact input and the values that request was served. Check that the stubs behave like the real tools. Use more `--reproduce-runs` for a rare failure |
| Good config also fails | The problem is older than this release. Find an earlier good config, or fix the grader |
| Many errors | Run the replay once by hand and read its error output. Check rate limits, and lower `--parallel` |
| Limit reached | Show the user what was used and ask before raising `--max-runs` or `--max-cost`. A new run starts from the beginning |
| Culprit found, no repair passes | Look at the good config's held-out result. Below 80%, the held-out cases or grader need work |
| Repair is clean but held-out drops | It fixes this case and breaks others. Look at the next option, or add cases and run again |
| `apply` refuses | The live config changed since the investigation, the code does not match, or it is a segment repair, which goes in the flag tool. Do not edit the result file to get past it. If the config changed, run again with the current one |

## After the fix

`scripts/trustgate_apply.py check` replays both configs in a regression case.

| Exit code | Meaning |
| --- | --- |
| 0 | The repaired config is clean and the failing one still fails |
| 1 | The check failed. If the repaired config fails, the problem is back. If the failing config no longer fails, the test may have stopped catching the problem |
| 2 | Undecided. Look at the errors and run it again |
