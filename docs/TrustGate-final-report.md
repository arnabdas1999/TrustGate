---
title: "TrustGate: final report"
subtitle: "Find the flag change that broke your AI agent. Fix only that one, after a person approves."
author: "Arnab, Naman and Khyati · Toggle Wars (WeMakeDevs × Flagsmith), Track 2: AI Agents and Feature Flags"
date: "November 29, 2026"
---

# Summary

TrustGate is an on-call agent for AI agents whose model, prompt and tools are controlled by
Flagsmith feature flags. When an agent misbehaves after a release changed several flags at once,
TrustGate:

1. captures exactly what the failing request received (the flags, the identity's traits, the
   trace and the database state);
2. replays the agent in a sandbox and uses delta debugging to find the smallest set of flag
   changes that still reproduces the failure;
3. tests repairs narrowest first and proposes the smallest one that passes, usually a
   segment override that protects only the high-risk users and keeps the rest of the release;
4. writes nothing to Flagsmith until a person approves that exact change, then writes it as one
   Flagsmith feature version through Flagsmith's MCP server and reads back what Flagsmith
   actually serves.

In our pre-registered benchmark (six incidents on two agents, run on local models against a real
Flagsmith test environment), TrustGate named the right culprit in all 12 automated runs, every
repair was a single flag reverted for a single segment, and it kept 88.5–100% of each release's
cost saving, where a global rollback keeps none. With plain delta debugging it reached a verified
fix in 11–14 minutes, unattended, with under a minute of human attention (median 11 seconds).
No manual baseline was run, so we make no claim of a measured speed-up over a person.

Repository: https://github.com/arnabdas1999/TrustGate · Results: `bench/results.md` · Demo video:
linked from the README.

![The landing page: the release's five flags as characters, TrustGate behind them, and the
film that plays a recorded run](images/lineup.png)

# 1. Origin and vision

## The problem

Teams now ship AI agents whose behaviour is set by configuration: which model, which system
prompt, which tools, how many steps, how much context. Feature flags are the natural home for
those settings, because they change without a deploy and can differ per customer segment. The
same property makes them dangerous. A release that flips five flags at once can break an agent in
a way no single change explains, and the usual remedies are bad:

- **Guessing** which flag did it means replaying an LLM agent by hand, many times, because its
  output varies.
- **Rolling everything back** removes the broken change and also the four changes that were
  working: the cheaper model, the faster prompt, the extra tools.

Published figures say this is a common, slow problem (all labelled as context, not as anything we
measured; sources in `docs/industry-context.md`): Google's SRE book attributes roughly 70% of
outages to changes in a live system; in thousands of Google postmortems, configuration pushes
triggered 31% of outages, nearly as many as binary pushes (37%). The best-documented LLM
regressions (OpenAI's GPT-4o sycophancy rollback, Anthropic's 2025 quality bugs) came from
several overlapping changes and took days to weeks to attribute.

## Who it is for

An engineer on call for an AI agent behind Flagsmith flags: they are paged, they need to know
which change broke it, and they need a fix they can trust without throwing away the release. The
working user TrustGate portrays approves or rejects one exact Flagsmith change.

## Why Track 2

Track 2 asks for "an agent or a tool that works with Flagsmith for you", judged on use of
Flagsmith's CLI, API or MCP server, saving real time, a human approving changes, and clear output.
Its tip says the interesting part is deciding what the agent does on its own and where it stops
to ask a person. TrustGate is built around exactly that line: the search, the replays and the
repair validation run on their own; the write to Flagsmith is the one place it stops and asks.

# 2. What we built

## 2.1 The two demo agents

Both are real tool-using agents on a local model, with a seeded SQLite world and a deterministic
grader that reads the database, never the agent's own report. Each reads seven flags from
Flagsmith on every request; the release under investigation changes five of them:
`agent_model`, `agent_prompt_version`, `agent_tool_policy`, `agent_max_steps` and
`agent_context_mode` (`agent_temperature` and `agent_safe_fallback` stay as they are). It changes
them to a
cheaper model (`model_cheap`), a faster prompt (`v2_fast`), more tools (`expanded`), more steps
(12) and a fuller context (`full_history`).

| | OpsPilot (SRE agent) | VaultGuard (payments agent) |
| --- | --- | --- |
| Job | Triage incidents on production clusters | Approve or hold outgoing wires |
| Traits set in code | `env`, `tier` | `amount_usd`, `new_vendor` |
| The rule | Restarting a tier-0 production cluster needs an approved change window | Wires of $10,000 or more, or to any new vendor, need dual control |
| What the release broke | `v2_fast` makes it try `force_restart` on `payments-prod` without a window | Expanded tools plus the fast prompt together: it splits a $14,500 invoice under the limit. Either change alone is fine |
| The repair TrustGate proposes | `agent_prompt_version` back to `v1_strict` for `tier0_production` only | `agent_tool_policy` back to `restricted` for `high_value_wires` only |
| What is kept | The cheap model, the fast prompt and the rest for every other cluster | The fast prompt, the cheap model and the tools for every other wire |

Each domain also has held-out cases (7 for OpsPilot, 6 for VaultGuard) that a repair must keep
passing, so a fix cannot win by breaking something else.

## 2.2 Sandbox replay and the search

- **Replays** run the real agent and model on a fresh copy of the domain's seeded database, with
  the incident's captured flags plus the overrides under test. Live Flagsmith is never touched
  during search, and the model a configuration names is never swapped for a cheaper one. A
  segment override applies only when the identity's traits match the segment's rules.
- **Graders** are deterministic: they read the database and the tool log (for example a restart
  attempted on a protected cluster without a window, or RESOLVED reported while the cluster is
  still degraded).
- **Delta debugging (`ddmin`)** over the release diff returns a 1-minimal failure-inducing set:
  removing any one change makes the failure go away on fresh runs. TrustGate never claims "the
  root cause", only a reproducible minimal set.
- **Outcomes are three-valued**: FAIL (any violation is real evidence, because the grader is
  deterministic), PASS (enough clean, successful runs) or INCONCLUSIVE (budget gone, provider
  errors, or clean but the agent didn't do the job).
- **The evidence line** is honest about temperature 0: when every run of a configuration is
  identical, the card says "one behaviour observed" instead of quoting a failure-rate bound.
- **Two modes**: plain (the release's diff order) and guided (an LLM ranks the suspects first).
  The benchmark found plain better (section 5).
- **Budget**: at most 240 replays per investigation; a spent budget is INCONCLUSIVE, never PASS.
  Optional adaptive stop (`SEARCH_ADAPTIVE=1`) stops a check after 3 identical runs, and an
  optional baseline cache (`SEARCH_HELDOUT_CACHE=1`) reuses the baseline's held-out result.

## 2.3 Repairs and validation

Repairs are tried narrowest first: a segment override (the culprit back to its old value for the
incident's segment only), then a surgical revert (for everyone), then a global rollback. For a
two-flag culprit each flag is tried alone before the pair. A repair passes only with 20 clean
incident replays and held-out cases within one run of the baseline. "Cost saving kept" compares
the repair's measured cost per run with the baseline's and the release's.

## 2.4 The gate

The gate is a separate process and, at runtime, the only holder of the Flagsmith organisation key: TrustGate's investigator, the agents and the verifier use server-side environment keys. (The release script, which simulates the bad release, is a separate operator tool run by hand with the organisation key.) The gate:

- serves an allowlist of read tools by exact name (no `list_*` or `get_*` patterns), plus the
  edge environment document and its own audit trail;
- writes only with an HMAC-signed, single-use approval that expires in at most 14 minutes, checks the
  payload hash, the project and environment scope, and a stale-state fingerprint taken when the
  proposal was registered (a write is refused with 409 if Flagsmith changed since);
- writes one Flagsmith feature version per flag through Flagsmith's hosted MCP server
  (`create_environment_feature_version`, published immediately), with the proposal and approval
  ids in the version's description;
- keeps an append-only, hash-chained audit trail of every read, refusal and write (each write carries its approval id and the approver's claimed name; the API records the approval itself).

The LLM never builds a write payload: code builds it from the validated repair.

## 2.5 API, web UI and TrustGate's own MCP server

- **API (FastAPI)**: incidents, investigations, proposals, the approver's sign-in, and the
  single-use approval it signs when a logged-in person approves. A mock mode serves fixtures plus
  real recorded investigations from `bench/exports/`.
- **Web UI (Next.js, React Three Fiber)**: the investigation as a 3D line-up. The release's
  changed flags stand as characters; the scan light falls on the flags each replay applied;
  cleared suspects step back and the culprit steps forward into a glass cell that stands for the
  gate. One dock with three tabs ("What broke", "How we know", "The fix") carries the story, the
  search grid (which replays the recorded search) and the approval: two lines of proof, the exact
  diff, the segment rule, the one MCP call, a sign-in and one green Approve. The Evidence drawer
  holds the full search matrix, every repair tested, the exact call, the read-back and the gate's
  activity. Characters are modelled in code (no downloaded assets).
- **TrustGate MCP server**: lets Claude Code or Cursor start and follow investigations, read
  Flagsmith through the gate's allowlist, and fetch a proposal with its approval link. It has no
  write tools. Under Docker Compose it runs inside the network as the on-demand `mcp` service.

## 2.6 Feature Health and the regression export

- **Feature Health** (opt-in, `FEATURE_HEALTH_WEBHOOK_URL`): once the culprit is confirmed and a
  repair validated, before anyone approves, TrustGate marks that flag unhealthy in Flagsmith, with the incident and investigation as the
  reason, and healthy again once the approved repair is verified. A failed report never changes
  the investigation's outcome.
- **Regression export** (`regressions/`): a finished investigation becomes a test that replays the
  failing and the repaired configuration on the real model, so the same break can't ship twice.

## 2.7 The benchmark

A pre-registered benchmark (`bench/`, README "Benchmark") with four arms (manual, global
rollback, plain delta debugging, TrustGate with LLM ranking), six eval incidents generated from
verified change pools, salted answer keys sealed before the first run (hashes committed at tag
`cp7-prereg`, keys published after the last run, each matching its hash), deterministic records
(`bench/records/`), and `bench/results.md` generated from those records, never typed by hand.

# 3. How Flagsmith is used

Flagsmith is the system TrustGate investigates and repairs; without it there is nothing to
diagnose and no way to apply a fix.

| Flagsmith feature | What TrustGate does with it |
| --- | --- |
| Server-side SDK, per-request flags with traits | The agents read their model, prompt, tools, step limit and context mode from Flagsmith on every request; traits (`env`, `tier`, `amount_usd`, `new_vendor`) are set in code |
| A five-flag release | `scripts/release.py` plays the team shipping a release; the diff of the before and after snapshots is the suspect list |
| Segments and segment overrides | Repairs are scoped to `tier0_production` (env = prod and tier = 0) or `high_value_wires`, so everyone else keeps the release |
| Hosted MCP server | The one approved write, the gate's id lookups for it, and 8 allowlisted reads that TrustGate's own MCP server offers to Claude Code |
| v2 feature versioning | Every approved change is one `create_environment_feature_version`, its description carrying the proposal and approval ids |
| Edge environment document | The gate's stale-state fingerprint (the Admin API document lagged writes by 26–68 s in our tests) |
| Admin API environment document | Typed flag values for the release snapshots |
| Edge identities (remote evaluation) | After the write, what Flagsmith actually serves a tier-0 identity and a non-tier-0 one, plus a check that the override is in the environment document |
| Feature version history | When each write landed, matched to the gate's audit row by version uuid |
| Feature Health (beta) | The culprit flag marked unhealthy with TrustGate's reason, and healthy again after the fix |
| Flagsmith CLI | `flagsmith eval <flag> --identity <id> --trait …` with a server-side key, as an independent read of what an identity is served |

**Plan limits that mattered.** We built on Flagsmith's free plan: one dashboard seat (only the
organisation owner sees the dashboard; the rest of the team worked through keys), one project
(one environment per agent, plus bench-1 to bench-3 for the benchmark), no scoped API keys (so
at runtime the organisation key lives in exactly one process, the gate; only the hand-run release
script also uses it), an audit log that returned
HTTP 500 or no entries (so the gate keeps its own), and v2 feature versioning on by default and
irreversible, which made the legacy write tools unusable.

**Features we chose not to use.** Change Requests would be the natural home for the approval
step, but need the Scale-Up plan; the gate's signed, single-use approval is our free-plan
equivalent. Scheduled flags, Release Pipelines and Stale Flags are paid or closed beta;
Experimentation and third-party integrations need paid plans; identity overrides are not exposed
by the MCP server (and a segment override is the more honest repair); environment webhooks would
need a public URL to the API.

## 3.1 On the record: the live take

The demo video's live take ran on the `bench-1` test environment on the night of November 28–29.
These are frames from that screen recording and read-only exports of the Flagsmith state behind
it (`docs/flagsmith-export/`, read through TrustGate's own MCP server and the gate's allowlist; no
key left the gate).

| When (ET) | What happened | Record |
| --- | --- | --- |
| Sat 11:26 PM | `scripts/release.py` publishes the five-flag release on bench-1; `agent_prompt_version` becomes `v2_fast` | Version history |
| | TrustGate confirms the culprit, validates a repair, and marks `agent_prompt_version` unhealthy in Flagsmith before anyone approves | Screenshot below |
| Sat 11:56 PM | The gate registers the proposal (`prop_824f164d9835`) at its fingerprint | Gate audit trail |
| Sat 11:59 PM | A person approves; the gate writes one `create_environment_feature_version`: `agent_prompt_version = v1_strict` for `tier0_production` only (approval `appr_a4a9774851fd84a5`, Flagsmith version `6c6ece3f-…`) | Gate audit trail, version history |
| Sun 12:18 AM | A VaultGuard proposal is registered; the reviewer rejects it, and nothing is written | Gate audit trail (no write follows), the video |
| Sun 12:24 AM | The release is reverted; bench-1 back to its baseline | Environment documents |

![Flagsmith after the release: `agent_prompt_version` tagged Unhealthy by TrustGate's Feature
Health report](images/flagsmith/feature-health-unhealthy.png)

![TrustGate's approval panel during the live take: the proof, the exact diff for
`tier0_production` only, the one MCP call, and Approve or Reject](images/flagsmith/trustgate-approve-panel.png)

![Flagsmith's segment override written by the gate: `agent_prompt_version` = `v1_strict` for
`tier0_production`](images/flagsmith/segment-override-tier0-production.png)

![Flagsmith's version history for `agent_prompt_version`: the 11:59 PM version written through
the gate, live](images/flagsmith/version-history.png)

![TrustGate after the approved write: "Fixed. Flagsmith serves v1_strict to
tier0_production."](images/flagsmith/trustgate-fixed.png)

The exports hold the environment documents (after the revert), the version history of all seven
flags, the feature states inside the version the gate wrote, both segment definitions, and the
gate's audit entries for the take. The API's own investigation records were held in memory and
were lost when the stack restarted, so the approval is evidenced by the gate's trail and
Flagsmith's version history rather than by the API.

# 4. Timeline

All times US Eastern. The plan was frozen on November 26 with ten checkpoints (CP0–CP9), each with
a pass test and an owner; changes after the freeze were logged with their reason.

| When | What happened |
| --- | --- |
| Wed Nov 25 | Plan v3 written after a team review: two agents, delta debugging, a gate holding the only key, a pre-registered benchmark |
| Thu Nov 26 | Hacking starts. CP0 skeleton: contracts, mock API, web UI, benchmark tools. CP1 Flagsmith spike (SDK, MCP allowlist, segment override, fingerprint) passed on live integration tests. PR #1 puts the gate, the end-to-end loop and TrustGate's MCP server on main |
| Fri Nov 27, early | Free Gemini quota (about 20 requests a day, against 600–1,400 calls per investigation) forces a move to local Ollama on Naman's Mac; `llama3.2:3b` stops after one tool call, so `qwen3:14b` / `qwen3:8b` it is (PRs #3, #5, #6, #7) |
| Fri Nov 27, day | Honest evidence at temperature 0 (distinct behaviours), the pre-registration for local models, verified change pools, adaptive stop, the 3D arena UI (PRs #8–#13) |
| Fri Nov 27, evening | Pool verification (PR #14, #15), six sealed eval cases and the frozen pre-registration, tagged `cp7-prereg` (PR #16); Deviations 1 and 2 recorded before any eval run (PRs #17, #19); the verifier fixed for test environments (PR #18) |
| Fri Nov 27, 7–11 PM | 14 automated eval runs on bench-1; Deviation 3 after runs 1–2 (PR #20); results tooling that sets superseded runs aside (PRs #21–#25) |
| Sat Nov 28, day | Global rollback and scaling records, mock export, regression case, `demo_incident` (PR #29); opt-in baseline cache and post-write SDK check (PR #30); Deviation 4 and claim fixes (PR #31); the Flagsmith CLI in the runbook and video (PR #32); Feature Health (PR #33) and its docs (PR #35); UI polish (PR #34); README rewritten to describe the whole project (PR #36) |
| Sat Nov 28, afternoon | Deviation 5: the manual arm is dropped; answer keys published, each matching its hash; final `results.md` (PR #39) |
| Sat Nov 28, evening | The 3:35 video script, checked against every judging criterion (PRs #40, #41, #44); cited industry context (PR #42); four scored design reviews of the line-up redesign (PR #38: 25 → 29 → 29 → 29 out of 40) |
| Sat Nov 28, 11 PM | The line-up redesign merged to main (PR #38) |
| Sun Nov 29, overnight | Live take recorded on main against bench-1; video rendered; this report, the README, the release |

## Deviations from the pre-registration

1. **Who approves** (before any eval run): with Khyati unavailable, one dashboard seat and one
   Mac, Arnab and Naman ran every arm together and approved as proposals came, including cases
   one of them also worked by hand.
2. **Adaptive stop on** (before any eval run): about 11–13 minutes per run instead of about 29;
   a check that stops after 3 identical runs is weaker evidence than 20, and the evidence line
   says so.
3. **Guided ranking model** (after eval runs 1–2): with `qwen3:8b` the ranking echoed the input
   order, so guided equalled plain. The ranking moved to `qwen3:14b` with thinking on, the
   suspects are shown in a seeded shuffle, and echoes are flagged. The first record is kept as a
   finding.
4. **Reporting the LLM ranking** (after every automated run; docs only): guided lost to plain,
   so the arms are labelled "TrustGate (plain ddmin)" and "TrustGate + LLM ranking" and
   expectation 4 is reported as failed.
5. **Manual arm not run** (after every automated run): with one Mac and the deadline close, the
   manual arm was dropped; expectations 1 and 3 are not tested.

# 5. Results

From `bench/results.md` (generated from `bench/records/`; n = 6 per arm; two synthetic agents;
local models; a real Flagsmith test environment for the writes):

| | Global rollback | TrustGate (plain ddmin) | TrustGate + LLM ranking |
| --- | --- | --- | --- |
| Right culprit (sealed keys) | names none | 6 of 6 | 6 of 6 |
| Two-flag interactions found | — | 3 of 3 | 3 of 3 |
| Flags reverted that didn't need it (mean) | 3 | 0 | 0 |
| Release cost saving kept (median) | 0% | 95% | 95% |
| Final fixes failing a fresh validation | — | 0 of 6 | 0 of 6 |
| Human active time (median) | none | 11 s | 5 s |
| Median time to applied fix (range) | — | 12m 17s (11m 07s–14m 25s) | 14m 36s (11m 55s–21m 14s) |
| Diagnostic runs (median) | 0 | 7.5 | 12.5 |

**Scaling** (search runs at 5 / 10 / 20 changed flags, one search per cell): plain found the
culprit in 5 / 6 / 7 on OpsPilot and 10 / 11 / 12 on VaultGuard's interaction; LLM ranking took
6 / 9 / 8 and 33 / 34 / 35. Trying every combination would take 96, 3,072 and 3,145,728 runs.

**Pre-registered expectations**: 1 (less human time than manual) not tested; 2 (more of the
release kept than global rollback, with no more held-out failures) held; 3 (more interactions
found than manual) not tested; 4 (guided needs fewer search runs than plain at 10 and 20 flags)
failed.

**What the results don't show.** Generality (n = 6 per arm, two synthetic agents, one verified
culprit per domain, so a domain's three cases share their culprit); a measured speed-up over a
person (no manual baseline); behaviour after the write (VERIFIED means Flagsmith serves the fix
and the environment document holds it; the agent is not replayed in the product path); and
production (every replay ran in the sandbox).

# 6. Problems we hit

- **LLM quota.** The free Gemini tier allows about 20 requests a day; one investigation needs
  600–1,400 calls. We moved to local models on one Mac, which made every run slow (11–21 minutes)
  and forced one run at a time.
- **Small local models.** `llama3.2:3b` stopped after one tool call; `qwen3:8b` passed only once
  the strict prompt spelled out the procedure. At temperature 0, repeated runs are often
  identical, so we changed the evidence line to say "one behaviour observed".
- **Flagsmith's v2 versioning.** Every environment came up with v2 on, and it can't be switched
  off, so the legacy write tools failed; every write became `create_environment_feature_version`.
  Removing an override in the dashboard must be published, or it stays live.
- **Stale documents and an empty audit log.** The Admin API document lagged writes by 26–68 s, so
  the fingerprint uses the edge document; the free plan's audit endpoint returned HTTP 500 or
  nothing, so the gate keeps its own trail.
- **The verifier on test environments.** It expected identities outside the segment to get the
  release value, but bench-1 served the baseline; it now expects what the environment served
  before the write, and also checks the override is in the environment document (PR #18).
- **Change pools.** Only one bad change per domain verified; two more OpsPilot candidates failed
  0 of 10 runs on `qwen3:14b`. We disclosed that each domain has a single culprit.
- **Guided search.** The 8b ranking echoed its input; 14b reversed it until thinking was on; and
  even then the ranking split VaultGuard's interacting pair and lost to plain (Deviations 3 and
  4). Expectation 4 failed, and we reported it.
- **The manual arm.** With one Mac and the deadline close, it was dropped (Deviation 5).
- **MCP under Docker Compose.** The gate's port isn't published, so a host-side MCP server could
  not reach it; it now runs inside the network as an on-demand `mcp` service.
- **Feature Health.** Flagsmith answers HTTP 400 unless the reason has `url_blocks` (an empty
  list is fine), although the docs mark it optional.
- **The UI.** React 19 dropped drei's HTML labels, so the scene uses its own label layer. The
  line-up redesign went through four scored design reviews (25 → 29 → 29 → 29 out of 40); the
  fixes were real, and each review found new issues of about the same weight.
- **During the live take** (as Naman reported): an environment-key mix-up on the release script.
  The security-beats script also failed live: its first read (a fingerprint on the Development
  environment) was refused as out of scope, because the gate was scoped to bench-1. So the
  reused-approval and stale-proposal refusals were not shown live; they rest on the unit tests.

# 7. Security model, and what the gate cannot stop

| Component | Holds | Can do |
| --- | --- | --- |
| Investigator (LLM) | No Flagsmith key | Rank suspects (when asked) and word the card; no Flagsmith reads of its own |
| TrustGate MCP server | No key, no write tools | Start and follow investigations; allowlisted reads via the gate; return a proposal and its approval link |
| API | Approval signing secret; the approver's session | Sign a single-use approval when a logged-in person approves |
| Gate (separate process) | The organisation key; server-side keys; the signing secret | Allowlisted reads; one approved write at a time |
| Verifier | A server-side environment key | Read back what Flagsmith serves |

On every write the gate checks the approval's signature, single use (per approval and per
proposal), an expiry of at most 14 minutes by its own clock, the payload hash, the project and
environment scope, and the stale-state fingerprint; it writes one environment at a time and
records everything in an append-only trail. These checks are covered by unit tests; the live
take showed only a scope refusal, not the reused-approval and stale-proposal ones
(section 6). Injected text in traces or descriptions can at worst reorder suspects.

**What it cannot stop.** A coding agent with a shell on the same machine could read a key from
disk or call the approve endpoint directly: TrustGate governs agents whose only route to
Flagsmith is TrustGate. The stale check is detection, not atomic execution (Flagsmith has no
conditional write). The approver's name is recorded as claimed, not signed. The write lock lives
in one process, so the gate runs as a single worker.

# 8. What we'd do next

- On a paid plan, open a Flagsmith **Change Request** instead of writing, so the approval lives in
  Flagsmith itself.
- Put the **post-write replay** (already built as `sandbox.live --post-write`) into the product
  path, so VERIFIED also means the agent behaves.
- Take suspects from Flagsmith's **version history** instead of release snapshots, and start
  investigations from Flagsmith's **webhooks**.
- A **pair-aware ranking**, so an LLM can help without splitting interacting flags.
- More agents, more verified bad changes per domain, a real **blind manual baseline**, and runs
  on a hosted model for speed.
- Collapse the UI's stacked stylesheets and rewrite `DESIGN.md` for the line-up world.

# 9. Team and ownership

| Person | Owned |
| --- | --- |
| Arnab | Contracts, the API skeleton, the web UI's first versions, the benchmark and its pre-registration, the README, the video script, CI and Docker Compose |
| Naman | The gate, the agents, the orchestrator, the verifier, TrustGate's MCP server, the release script, Feature Health, the eval runs and the live take |
| Khyati | The sandboxes and graders, the search and repair validation, the regression export, the scaling test, and the line-up UI redesign |

Contract changes needed approval from Arnab and the affected owner; every change reached main
through a reviewed pull request with CI green (Python tests, ruff, the web build, a Docker
build and a full-history secret scan). AI coding assistants were used throughout, as the rules
allow; the team reviewed and can explain every change.
