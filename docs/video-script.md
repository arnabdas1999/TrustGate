# Demo video: script and shot list (about 3:30)

Recorded on Naman's Mac (Ollama with the local models, the Flagsmith dashboard seat). Target
3:30, hard cap 4:00. The rules ask only for "a short demo video of the working project"; the
judges score whether it "clearly show[s] the problem, what you built and how Flagsmith fits in".
Track 2 also scores: uses Flagsmith's CLI, API or MCP server; saves real time; a human approves
changes; clear output. Every shot below serves one of those.

Honesty rules for the edit:
- Every number on screen was measured (bench/results.md) or is a published figure labelled
  "published figure, not our measurement" with its source.
- A sped-up stretch says so on screen, with the real duration ("12 min of sandbox replays,
  shown faster").
- Anything replayed from a recording says "Replaying the recorded run" (the UI does this).
- The approve moment is one real, uncut take against live Flagsmith.
- No manual baseline was run: never say "faster than an engineer" or "cuts MTTR".

Which UI: if PR #38 is merged, the search view is the line-up (flag characters) and the search
lattice; otherwise it is the arena (sandbox pods, the gate, the Prod robot). The beats are the
same either way; the notes say where they differ.

If PR #38 is merged, these are the screens the shots land on:
- The investigation page shows one panel at a time, in a dock down the right: "What broke", "How
  we know" (the search grid) and "The fix". It opens on the search while that replays and on
  "The fix" when an approval is waiting; a click holds another tab. Space plays or pauses the
  replay, the arrow keys step it, E opens Evidence.
- A finished investigation replays its search once, the first time it is opened in a tab, and
  says "Replaying the recorded run". To start a take on the finished state, open it once
  beforehand or press Skip.
- Shot 4: the culprit stands under an amber glass cell tagged "Gate · shut until you approve".
  On Approve the cell lifts open for about a second and a half ("Gate · open for this one
  change", and "Gate · writing the change" behind the row), then it is gone and the panel shows a
  large green "Fixed. Flagsmith serves v1_strict to tier0_production."
- Shot 5: "The fix" has "What the gate did" (the call, the approver, the payload hash) and the
  `flagsmith eval` commands to copy. The full payload and the gate log are folded sections in
  Evidence: open "The exact call the gate sends" and "Gate activity".
- The landing page's "How it works" shows the recorded opspilot-eval-1 trace: `force_restart`
  denied by RBAC and a final status of `AWAITING_CHANGE_WINDOW`, not RESOLVED. Shot 1 uses the
  live `demo_incident` output instead; say only what that take shows.

## Before recording (Naman's Mac, about 30 min)

- [ ] `git pull` main; `uv sync`; Ollama running with `qwen3:14b` and `qwen3:8b`
- [ ] `.env` and `.env.gate` from `scripts/setup_env.sh`; the API points both agents at bench-1
  (`TRUSTGATE_ENVIRONMENT_OPSPILOT` and `TRUSTGATE_ENVIRONMENT_VAULTGUARD`); the gate allows bench-1
- [ ] `FEATURE_HEALTH_WEBHOOK_URL` set in `.env` (Feature Health shots)
- [ ] `SEARCH_ADAPTIVE=1` in `.env`, as in the eval (shorter runs)
- [ ] Production build: `docker compose up --build` with `MOCK=0`, so no dev-server badge
- [ ] Claude Code open in the repo folder with the compose `.mcp.json` (README, "Use TrustGate
  from Claude Code"); `investigate_incident` appears in its tools
- [ ] Flagsmith CLI installed (`brew install Flagsmith/tap/flagsmith`); in one terminal:
  `export FLAGSMITH_ENVIRONMENT_KEY="$(grep '^FLAGSMITH_SERVER_KEY_BENCH_1=' .env | cut -d= -f2-)"`
  (never echo it)
- [ ] bench-1 at its baseline (fingerprint `d50c5682`)
- [ ] Browser: 1440x900, zoom 100%, a clean profile, notifications off. Tabs: TrustGate
  (http://localhost:3000), the Flagsmith dashboard on bench-1 (feature list, and
  `agent_prompt_version`'s page), `bench/results.md` on GitHub
- [ ] Open the TrustGate inbox once before the take (the 3D scene compiles on first load)
- [ ] No keys, passwords or `.env` contents anywhere on screen; sign in with the approver
  password typed, not pasted from a visible file
- [ ] Screen recorder set to capture the whole session at 1440x900

## Capture plan (record in this order; the edit puts it in story order)

The live OpsPilot investigation takes about 12 minutes. Start it first and record the other
shots while it runs.

| Clock | Do | Captures |
| --- | --- | --- |
| T+0 | Ship the release into bench-1: `uv run --env-file .env.gate python -m scripts.release --environment bench-1 --confirm-environment bench-1`. Show the Flagsmith version history with the five changes | Shot 1 (Flagsmith side) |
| T+1 | Capture the incident: `uv run --env-file .env python -m scripts.demo_incident --domain opspilot --environment bench-1`. It prints the incident id and the agent's tool calls (the forced restart, the false RESOLVED) | Shot 1 (agent side) |
| T+2 | In Claude Code: *"Investigate incident `<id>` in plain mode and show me the proposed change."* Show the `investigate_incident` call, then click through to TrustGate | Shot 2 |
| T+3 | Leave the investigation page open. Record the first replays in real time; keep the recorder running for the time-lapse | Shot 3 (live part, time-lapse) |
| T+5 to T+12 | When search isolates the culprit, switch to the Flagsmith tab: `agent_prompt_version` marked unhealthy, with TrustGate's reason | Shot 3 (Flagsmith moment 0) |
| T+13 | "Needs approval": record the proposal, the Evidence drawer for two seconds, sign in, **Approve and apply**, the gate beat, Verified. One uncut take | Shot 4 |
| T+15 | Flagsmith tab: the `tier0_production` override, the version history entry with the ids, Feature Health back to healthy. TrustGate Evidence: the exact MCP call and the gate's audit row | Shot 5 (moments 1–3) |
| T+17 | Terminal: `flagsmith eval agent_prompt_version --identity payments-prod --trait env=prod --trait tier=0` prints `v1_strict`; `flagsmith eval agent_prompt_version --identity staging-api --trait env=staging --trait tier=2` prints `v2_fast`. Optional: `uv run --env-file .env python -m sandbox.live --domain opspilot --case hero --post-write 3 --key-var FLAGSMITH_SERVER_KEY_BENCH_1` prints "post-write: 3/3 passed" | Shot 5 (moment 4) |
| T+18 | VaultGuard on the same release: `scripts.demo_incident --domain vaultguard --environment bench-1`, then from Claude Code or the UI investigate it in plain mode (about 13 min). Record its end: two flags forward (the tools × prompt pair), the proposal reverting `agent_tool_policy` for `high_value_wires` | Shot 6 |
| While VaultGuard runs | Optional security beat: `docker compose exec api python -m scripts.security_beats` (targets the Development environment; leaves it as it found it): a reused approval refused, a stale proposal refused, a disallowed read refused | Shot 6 (security) |
| While VaultGuard runs | `bench/results.md` on GitHub: the results table and "What this shows" | Shot 7 |
| After | Clean up bench-1: `scripts.release --environment bench-1 --confirm-environment bench-1 --revert "data/releases/bench-1/<time>/baseline_env.json"`, remove both segment overrides in the dashboard and **publish** (v2 keeps an unpublished removal live), then check the fingerprint is back at `d50c5682` | |

## Shots and voice-over

Voice-over is about 150 words a minute; each line fits its slot.

| Time | Screen | Voice-over |
| --- | --- | --- |
| 0:00–0:25 | **1. The problem.** `demo_incident`'s output: the agent force-restarts `payments-prod` and reports RESOLVED; the cluster is still degraded. The Flagsmith version history: five flags changed. Caption, labelled: "Google SRE: roughly 70% of outages are due to changes in a live system. Published figure, not our measurement. sre.google/sre-book/introduction" | "Last night a release changed five feature flags behind our AI ops agent. Since then it restarts a protected payments cluster without approval, and says the incident is resolved when it isn't. Which flag did it? Rolling all five back throws away the four changes that work." |
| 0:25–0:45 | **2. Ask from Claude Code.** The prompt, the `investigate_incident` tool call through TrustGate's MCP server, the link it returns. Cut to the TrustGate inbox: the OpsPilot incident, searching | "So we ask from Claude Code. It calls TrustGate's own MCP server. TrustGate can read Flagsmith, but it holds no key that can change it. Only a separate gate can write, and only what a person approved." |
| 0:45–1:35 | **3. The search.** About 8 s of live replays, then the time-lapse with the caption "12 min of sandbox replays, shown faster". The suspects narrow 5 → 2 → 1 (line-up: cleared flags step back, the culprit steps forward; arena: pods turn red and green). The story panel: "agent_prompt_version broke OpsPilot". **Flagsmith moment 0** (4 s): the dashboard shows `agent_prompt_version` unhealthy, with TrustGate's reason | "TrustGate replays the agent in a sandbox, with the exact flags the failing request received, and grades every run on the database, not on what the agent says. It's delta debugging: test part of the release, keep the part that still fails. Five suspects, then two, then one: the prompt change. The cheaper model everyone suspected is innocent. And before anyone approves anything, TrustGate marks that flag unhealthy in Flagsmith itself." |
| 1:35–2:20 | **4. The fix and the approval** (real time, uncut). The diff: `v2_fast` → `v1_strict`, for `tier0_production` only. Evidence for 2 s: repairs tested narrowest first, global rollback keeps 0%. "Expires in". Sign in, **Approve and apply**, the gate beat ("writing the change"; arena: the gate opens and the fix flies to Prod), then Verified | "It tests repairs narrowest first and proposes the smallest one that passes: the old prompt, for tier-0 production only. Everyone else keeps the faster prompt and the cheaper model. Nothing is written yet. A person reads the exact change and approves it. The approval is signed, used once, and expires within fifteen minutes. The gate writes it, then checks what Flagsmith actually serves. Verified." |
| 2:20–2:55 | **5. Flagsmith, proved.** Moment 1: the dashboard's new `tier0_production` override. Moment 2: its version history entry, the description carrying the proposal and approval ids. Feature Health back to healthy. Moment 3: TrustGate's Evidence, the exact `create_environment_feature_version` call and the gate's audit row. Moment 4: the terminal, `flagsmith eval` → `v1_strict` for tier-0, `v2_fast` for staging | "Here it is in Flagsmith: a segment override for tier-0, written as a new feature version, with the proposal and approval ids in its description. Feature Health is healthy again. Every write is one MCP call, recorded in the gate's audit trail. And Flagsmith's own CLI agrees: tier-0 gets the strict prompt, staging keeps the fast one." |
| 2:55–3:15 | **6. A harder bug, and what the gate refuses.** VaultGuard: two flags forward, the tools × prompt pair; the proposal reverts `agent_tool_policy` for `high_value_wires` only. Optional, 4 s: the security beat's three refusals | "Same tool, a payments agent. This bug only appears when two flags change together, and the narrowest fix wins again: the tools, reverted for high-value wires only. And the gate refuses what it should: a reused approval, a stale proposal, a read it doesn't allow." |
| 3:15–3:35 | **7. Results and close.** `bench/results.md`: the results table. Caption: "n = 6 per arm, two synthetic agents, local models. No manual baseline was run." End card: TrustGate · github.com/arnabdas1999/TrustGate | "In our benchmark it named the right culprit in all 12 runs, reached a verified fix in 11 to 14 minutes with plain search, and kept 88 to 100 percent of each release, where a rollback keeps none. Under a minute of human time. TrustGate." |

## After recording

- [ ] Edit to about 3:30 (cap 4:00); captions on; the time-lapse and every published figure
  labelled as above
- [ ] Check every number on screen against `bench/results.md`
- [ ] Upload (YouTube unlisted or Loom; the rules don't name a platform) and paste the link at
  the top of the README
- [ ] bench-1 is back at fingerprint `d50c5682`
- [ ] Tag `v1.0`; submit the repo URL and video link before 9:30 AM ET Sunday (8:00 PM IST)
