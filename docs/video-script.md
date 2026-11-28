# Demo video: script and shot list (2:30)

Record Saturday 3:30–5:30 AM ET, on Naman's Mac, with nothing else running on it (code freeze at
5:30 AM ET). Every number on screen must be
measured; anything replayed from cache is labelled "replayed from cache" on screen. Do one take of
the approve moment against live Flagsmith with no cache.

What the judges score in the video: does it clearly show the problem, what we built and how
Flagsmith fits in. Track 2 also scores: uses Flagsmith's CLI, API or MCP server; saves real time;
a human approves changes; clear output. Every shot below serves one of those.

## Before recording

- [ ] Naman's Mac: Ollama running with `qwen3:14b` and `qwen3:8b`; `.env` from `scripts/setup_env.sh`
- [ ] Production build: `docker compose up --build` with `MOCK=0` (no dev-server badge on screen); gate healthy
- [ ] The scene has loaded once before the take (the 3D stage takes a few seconds the first time)
- [ ] An investigation shows one panel at a time, in a dock down the right of the line-up: "What
  broke", "How we know" (the search grid) and "The fix" (the approval). It opens on the search
  while that replays and on "The fix" when an approval is waiting; a click holds another tab.
  Space plays or pauses the replay, the arrow keys step it, E opens Evidence
- [ ] The landing page's "The incident" block shows the recorded opspilot-eval-1 trace: the agent
  tries `force_restart` on tier-0 payments-prod, RBAC denies it, and it reports
  `AWAITING_CHANGE_WINDOW`. That trace does not say "resolved". If the 0:00 shot uses a different
  capture that does, check the voice-over still matches what is on screen
- [ ] An investigation replays its search by itself the first time it is opened in a tab, and says
  "Replaying the recorded run" while it does. For a take that should start on the finished state,
  open it once beforehand or press Skip; to show the replay again, press play in "The search"
- [ ] The Flagsmith dashboard on Naman's account (free plan: one seat), OpsPilot Prod open, flags visible
- [ ] About 3:15 AM ET: start one fresh OpsPilot investigation on bench-1 through the API (not
  `run_arms`, so no eval record). It reaches "Needs approval" in about 12 minutes; don't sign in
  yet. Reset bench-1 to fingerprint d50c5682 after the take
- [ ] VaultGuard interaction run ready (cached is fine, labelled)
- [ ] `FEATURE_HEALTH_WEBHOOK_URL` set in the Mac's `.env` (Feature Health shots); a second browser tab on the dashboard's feature list
- [ ] Flagsmith CLI installed (`brew install Flagsmith/tap/flagsmith`); reads only, with a server key
- [ ] Claude Code open with the TrustGate MCP server configured (README, "Use TrustGate from Claude Code")
- [ ] `bench/results.md` generated from the eval records
- [ ] 1440x900 browser window, zoom 100%, notifications off, clean profile, no keys anywhere on screen

## Shots

| Time | Screen | Voice-over | Have ready |
| --- | --- | --- | --- |
| 0:00–0:12 | OpsPilot chat reports "payments-prod resolved"; the database view shows it still degraded (or, from the app: the landing page's "The incident" block, the recorded tool calls with `force_restart` denied by RBAC). Flagsmith version history: 5 flags changed last night | "Our AI agent broke right after five feature flags changed at once. Which one? Rolling all five back throws away the improvements that work." | Hero trace, Flagsmith tab |
| 0:12–0:30 | Claude Code: "investigate the payments agent incident" calls TrustGate's MCP server. Cut to the landing page for a few seconds of its film (the line-up: five flag characters, the scan light, "Which one did it?"; it is labelled a dramatised recorded run), scroll past "How it works" (the incident, then four steps with the real flag changes, replays, repairs and MCP call), then to Incidents: the OpsPilot card, amber "Needs approval" | "You ask from Claude Code, through TrustGate's own MCP server. TrustGate holds no key that can write to Flagsmith: only a separate gate does, and it writes through Flagsmith's MCP server." | Claude Code window, inbox |
| 0:30–0:58 | Click the OpsPilot card. The line-up: the release's five flags as characters, TrustGate behind them. The search replays: the scan light falls on the flags each replay applied, the grid in "How we know" fills row by row and its counter falls 5 → 2 → 1, cleared flags step back and `prompt_version` steps forward. The replay ends held on the full grid. Click one row to light the flags that replay applied. Then the "What broke" tab: "agent_prompt_version broke OpsPilot" **Flagsmith moment 0:** cut to the Flagsmith dashboard for two seconds: `agent_prompt_version` marked unhealthy, reason naming the incident and the investigation | "It replays the agent in sandboxes: every replay is one combination of the release's flags, graded on the database, not the agent's word. Delta debugging narrows five suspects to one. The obvious suspect, the cheaper model, is innocent. And it tells Flagsmith itself: the culprit flag is marked unhealthy before anyone approves anything." | Live or cached run |
| 0:58–1:18 | The culprit stands under an amber glass cell tagged "Gate · shut until you approve", with its own tag "fix: tier0_production only"; TrustGate's tag reads "waiting for you". "The fix" tab (marked "needs you"): two lines of proof, the red/green diff (`v2_fast` → `v1_strict` for tier0_production only), "Expires in", and the line naming the one MCP call the gate will send. Then open Evidence for two seconds (repairs tested: segment override proposed, global rollback keeps 0%) | "It proves the narrowest repair: keep the faster prompt and the cheaper model everywhere, except for tier-0 customers. Here is the exact change it will make, and nothing happens until a human approves it." | Proposal waiting |
| 1:18–1:42 | Sign in, click the green Approve and apply. For about a second and a half the cell lifts open, tagged "Gate · open for this one change", and the tag behind the line-up reads "Gate · writing the change". Then the cell is gone, the culprit is tagged "fixed", the tag reads "Flagsmith · serving the fix", and the panel shows a large green "Fixed. Flagsmith serves v1_strict to tier0_production." with "What the gate did" under it. **Flagsmith moment 1:** cut to the dashboard, `agent_prompt_version`, the new `tier0_production` segment override. **Flagsmith moment 2:** its version history, the new feature version whose description carries the proposal and approval ids. Back to the line-up: Verified, and the dashboard's Feature Health turns healthy again | "One approval, one exact change, used once, written as a Flagsmith feature version through Flagsmith's MCP server. Then it checks what Flagsmith actually serves: tier-0 gets the strict prompt, everyone else keeps the fast one." | Live take, no cache; dashboard tab open on the feature |
| 1:42–1:50 | **Flagsmith moment 3:** on "The fix", "What the gate did" names the call, the approver and the payload hash; for the payload, open Evidence and the folded sections "The exact call the gate sends" and "Gate activity". The exact MCP call (`create_environment_feature_version` with its payload) and the gate's audit row for it: who approved, payload hash, fingerprints before and after | "Every write is one recorded MCP call, and the gate keeps its own hash-chained trail." | Same investigation |
| 1:50–1:56 | **Flagsmith moment 4:** a terminal (the commands can be copied from "Check it yourself with Flagsmith's CLI" on "The fix"). `flagsmith eval agent_prompt_version --identity payments-prod --trait env=prod --trait tier=0` prints `v1_strict`; with `--identity staging-api --trait env=staging --trait tier=2` it prints `v2_fast` (the release was shipped into bench-1 for the take) | "And Flagsmith's own CLI agrees: tier-0 gets the strict prompt, everyone else keeps the fast one." | Terminal with `FLAGSMITH_ENVIRONMENT_KEY` set from `.env` (never echoed), before resetting bench-1 |
| 1:56–2:12 | VaultGuard line-up: the search ends with two flags forward, the tools × prompt pair, and the gate's cell over `tool_policy` alone; the agent split a $14,500 invoice to slip under the approval line. The proposal: revert only `agent_tool_policy`, only for `high_value_wires` | "Same tool, a payments agent. This bug only appears when two flags change together. The narrowest fix wins: revert only the tools, only for high-value wires; the fast prompt stays." | Recorded VaultGuard eval run, labelled "recorded" |
| 2:12–2:30 | `bench/results.md` table | "In our benchmark, TrustGate with plain delta debugging found the culprit in all 6 runs: about 3 to 5 minutes to the first suspect and 11 to 14 to a verified fix, with under a minute of human approval. In all 12 runs it named the right culprit and kept 88 to 100 percent of the release, where a global rollback keeps none." Say n = 6 per arm. Any industry number on screen is labelled "published figure, not our measurement", with its source. End on the repo URL | Final results.md |

Optional security beat (from `scripts/security_beats.py`): a reused approval refused, a stale
proposal refused, a denied read. Take its time from the VaultGuard shot.

## After recording

- [ ] Edit to 2:30 or less; captions on
- [ ] Upload unlisted; paste the link at the top of the README
- [ ] Tag `v1.0`
