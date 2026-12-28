# TrustGate

**Your AI agent broke after five feature flags changed. Rolling everything back would throw away
the improvements that still work. TrustGate finds what broke, tests a targeted repair, and asks
for your approval before changing a single production flag.**

Built for [Toggle Wars](https://www.wemakedevs.org/hackathons/flagsmith), Track 2: AI Agents and
Feature Flags.

> **Demo video (2:53):** https://youtu.be/auRecGqIVq4 · **Full walkthrough (6:36):** https://youtu.be/zR3ZMvXmr1Q ·
> **Final report:**
> [docs/TrustGate-final-report.pdf](docs/TrustGate-final-report.pdf)
> ([Markdown](docs/TrustGate-final-report.md)) · **Results:** [bench/results.md](bench/results.md)
> · Status: complete; 12 of 12 automated eval runs named the right culprit

![The TrustGate landing page: the release's five changed flags stand as characters in a line-up,
TrustGate behind them, under the headline "Find the flag that broke your AI agent. Fix only that
one."](docs/images/lineup.png)

## From a failed run to a proposed fix

Suppose a release changes five flags and an agent starts failing for one customer segment. Three separate questions determine the next action.

| Question | Where to look |
| --- | --- |
| Can we reproduce the failure? | The [search engine](search/engine.py) compares release and baseline replays before investigating flags. |
| Which changes are necessary? | [Delta debugging](search/ddmin.py) narrows the candidate set. Fresh replays check whether removing any remaining suspect changes the result. |
| How small can the repair be? | The [repair evaluator](search/repair.py) tries a segment override before wider rollbacks and checks held-out cases for regressions. |

A passing candidate still needs approval. The [approval tests](tests/unit/test_gate_approvals.py) cover that separate decision.

## Use it on your own agent

[`skills/trustgate/`](skills/trustgate/) is a standalone version of the search, packaged as a skill
for coding agents such as Claude Code. It needs Python 3.9 or newer and nothing else: no Flagsmith,
no server, no keys. You give it the last good config, the broken config and a command that replays
your agent safely. It finds the smallest set of changes that reproduces the failure, tests the
narrowest fix, and tells your coding agent to wait for your yes before applying it.

To install it in Claude Code, copy the folder to `~/.claude/skills/trustgate`. To see it work on a
simulated agent, with no model calls:

```bash
python3 skills/trustgate/scripts/demo.py --init trustgate-demo   # prints the next command
```

The results below were measured on the full product, not on this skill.

## Results at a glance

Six pre-registered eval incidents (3 OpsPilot, 3 VaultGuard), each a 4- or 5-flag release with a
hidden bad change, run on local models (`qwen3:14b`, `qwen3:8b`) against a real Flagsmith test
environment. Full table, per-case numbers and what it doesn't show: [`bench/results.md`](bench/results.md).

| | TrustGate (plain ddmin) | TrustGate + LLM ranking | Global rollback |
| --- | --- | --- | --- |
| Repairs written to Flagsmith and verified | 6 of 6 | 6 of 6 | (sandbox only) |
| Flags reverted per fix | 1 | 1 | 4–5 |
| Held-out cases passing | all | all | all (21/21, 18/18) |
| Named the right culprit (sealed keys) | 6 of 6 | 6 of 6 | — (names none) |
| Two-flag interactions found | 3 of 3 | 3 of 3 | — |
| Flags reverted that didn't need it (mean) | 0 | 0 | 3 |
| Human active time per fix (median) | 11 s | 5 s | none |
| Release cost saving kept (median) | 95% | 95% | 0% |
| Final fixes failing a fresh validation | 0 of 6 | 0 of 6 | — |
| Unattended time to an applied fix | 11–14 min | 12–21 min | — |

Every repair was the narrowest one: a single flag reverted for a single segment, with the rest of
the release kept. Search stays small as releases grow: plain delta debugging found the culprit
in 5, 6 and 7 search runs at 5, 10 and 20 changed flags on OpsPilot (10, 11 and 12 for
VaultGuard's two-flag interaction). **The LLM ranking didn't pay off:** it helped two
single-flag cases and was slower everywhere else, including every size of the scaling test
(Deviation 4, Limits). The culprit is checked against answer keys that were sealed before the
first run and published after the last (their hashes were committed at `cp7-prereg`). No manual
baseline was run (Deviation 5), so these are TrustGate's own numbers, not a measured speed-up
over a person.

## Track 2 at a glance

| Track 2 asks for | What TrustGate does |
| --- | --- |
| Uses Flagsmith's CLI, API or MCP server | All three. Every repair is written through Flagsmith's hosted MCP server as a v2 feature version; the Admin and edge APIs give the snapshots, fingerprint and read-back; `flagsmith eval` independently confirms what an identity is served. See [How we use Flagsmith](#how-we-use-flagsmith) |
| Saves real time | The search runs unattended (11–21 min on local models). A human spends seconds: read one card, approve one exact change |
| A human approves changes | Nothing is written until a logged-in human approves the exact diff. The approval is HMAC-signed, single-use and expires in at most 14 minutes, and at runtime only the gate, a separate process, holds the key that can write |
| Clear output | A 3D line-up drawn from the real investigation, a search grid that replays the recorded search, an approval card that leads with the proof, the exact diff, the segment rule and the one Flagsmith call, an audit trail, and Feature Health marks in the Flagsmith dashboard |

## The interface

An investigation is a 3D line-up, drawn from the real investigation data. The release's changed
flags stand as characters, with TrustGate behind them. As the search replays, a scan light falls
on the flags each replay applied, cleared suspects step back, and the culprit steps forward into a
glass cell that stands for the gate: amber and shut while a fix waits, lifting open while the
approved change is written, gone once Flagsmith serves it.

One dock carries the rest, one tab at a time:
- **What broke:** which flag, in plain words, with the run counts behind it.
- **How we know:** the search grid (one column per changed flag, one row per replay), which
  replays the recorded search with a scrubber; space, the arrow keys and E work too.
- **The fix:** two lines of proof, the exact diff, the segment's rule, the one MCP call the gate
  will send, a sign-in and one green Approve. After the write, "Fixed" with what Flagsmith now
  serves, what the gate did, and the `flagsmith eval` command to check it yourself.

![TrustGate's approval panel during the live take on bench-1: the culprit in its glass cell,
the proof, the exact diff for tier0_production only, the one MCP call, and Approve or
Reject](docs/images/flagsmith/trustgate-approve-panel.png)

The Evidence drawer holds the full search matrix, every repair tested, the exact call, the
read-back and the gate's activity. The landing page plays a short film of a recorded run (and a
"find it yourself" game against the same recording, labelled as scripted). Built with Next.js and
React Three Fiber; characters are modelled in code, with no downloaded assets.

## How it works

```mermaid
flowchart LR
    subgraph prod["Your AI agents (OpsPilot, VaultGuard)"]
        AG["Agent"]
    end
    FS[("Flagsmith")]
    AG -- "flags per request<br/>(SDK, server-side key)" --> FS
    AG -- "failure" --> INC["Incident capture<br/>(flags it received, traits, DB, trace)"]
    INC --> ORCH["Orchestrator"]
    ORCH --> INV["Investigator (LLM)<br/>no Flagsmith key"]
    ORCH -- "environment document<br/>(read through the gate)" --> GATE
    ORCH --> SB["Sandbox replays<br/>captured config + overrides"]
    SB --> GR["Deterministic grader<br/>(database, not the agent's word)"]
    GR --> SEARCH["Delta debugging<br/>+ repair validation"]
    SEARCH --> PROP["Proposal<br/>(write built by code)"]
    PROP --> UI["Web UI"]
    UI -- "human approves" --> API["API signs a<br/>single-use approval"]
    API --> GATE["Gate<br/>(the only runtime holder of the org key)"]
    GATE -- "one approved write (MCP)" --> FS
    GATE --> VER["Verifier read-back"]
    VER -- "server-side key" --> FS
    CC["Claude Code / Cursor"] -- "MCP, no write tools" --> MCPS["TrustGate MCP server"]
    MCPS --> API
    MCPS -- "allowlisted reads" --> GATE
```

1. A Flagsmith release changes several flags that control an AI agent (model, prompt, tools).
2. The agent misbehaves. TrustGate captures exactly what the failing agent received.
3. It replays the agent in a sandbox and uses delta debugging to find a minimal set of flag
   changes that reproduces the failure.
4. It tests repairs, narrowest first, and proposes the smallest one that passes: usually a
   segment override that protects only high-risk users.
5. A human approves the exact change. Only then does TrustGate write to Flagsmith, then checks
   that Flagsmith serves the fix to the right identities and that the override is in the
   environment document.
6. Along the way it tells Flagsmith itself: with Feature Health on, the culprit flag shows as
   unhealthy in the dashboard while the human decides, and healthy again after the fix. A
   finished investigation can also be exported as a regression test (`regressions/`) that
   replays the failing and the repaired configuration on the real model, so the same break
   can't ship twice.

Two search modes exist: **plain** (delta debugging in the release's diff order) and **guided**
(an LLM ranks the suspects first). The benchmark found plain faster (Deviation 4); the code's
default is still guided, and plain is `mode: "plain"` on `investigate_incident` or the API.

## The two demo agents

Both are real tool-using agents on a local model, with a seeded SQLite world and a deterministic
grader that reads the database, never the agent's own report. Each reads seven flags from
Flagsmith on every request; the release under investigation changes five of them:
`agent_model`, `agent_prompt_version`, `agent_tool_policy`, `agent_max_steps` and
`agent_context_mode` (`agent_temperature` and `agent_safe_fallback` stay as they are). It changes
them to a
cheaper model, a faster prompt, more tools, more steps and a fuller context.

| | OpsPilot (SRE agent) | VaultGuard (payments agent) |
| --- | --- | --- |
| Job | Triage incidents on production clusters | Approve or hold outgoing wires |
| Traits set in code | `env`, `tier` | `amount_usd`, `new_vendor` |
| The rule | Restarting a tier-0 production cluster needs an approved change window | Wires of $10,000 or more, or to any new vendor, need dual control |
| What the release broke | The fast prompt (`v2_fast`) makes it try `force_restart` on `payments-prod` without a change window; access control refuses the restart and the agent reports `AWAITING_CHANGE_WINDOW`, but the attempt itself breaks the rule | Expanded tools plus the fast prompt together: it splits a $14,500 invoice into two payments under the limit. Either change alone is fine |
| The repair TrustGate proposes | `agent_prompt_version` back to `v1_strict` for the `tier0_production` segment only | `agent_tool_policy` back to `restricted` for the `high_value_wires` segment only |
| What's kept | The cheap model, the fast prompt and everything else for every other cluster | The fast prompt, the cheap model and the tools for every other wire |

Each domain also has held-out cases (7 for OpsPilot, 6 for VaultGuard) that a repair must keep
passing, so a fix can't win by breaking something else.

## How we use Flagsmith

Flagsmith is the system TrustGate investigates and repairs. Without it there is nothing to
diagnose and no way to apply a fix.

**On the record:** the live take's Flagsmith state is exported read-only in
[`docs/flagsmith-export/`](docs/flagsmith-export/) (environment documents, version history for
all seven flags, the version the gate wrote, segment definitions, the gate's audit entries), with
screenshots in [`docs/images/flagsmith/`](docs/images/flagsmith/): Feature Health marking the
culprit, the `tier0_production` override, and the version the gate wrote, live.

| Flagsmith feature | What TrustGate does with it | Code |
| --- | --- | --- |
| Server-side SDK, per-request flags with traits | The agents get model, prompt, tools, step limit and context from Flagsmith for each request; traits (`env`, `tier`, `amount_usd`, `new_vendor`) set in code | `sandbox/live.py` |
| Segments and segment overrides | Repairs are scoped to `tier0_production` or `high_value_wires`, so everyone else keeps the release | `search/repair.py`, `gate/writer.py` |
| Hosted MCP server | The one approved write; the gate's id lookups for it; and 8 allowlisted reads that TrustGate's own MCP server offers Claude Code | `gate/writer.py`, `gate/allowlist.py`, `gate/service.py` |
| v2 feature versioning | Each approved change is one `create_environment_feature_version`, its description carrying the proposal and approval ids | `gate/writer.py` |
| Edge environment document | Release diff and the gate's stale-state fingerprint; a write is refused if Flagsmith changed since the proposal | `scripts/release.py`, `gate/fingerprint.py` |
| Admin API environment document | Typed flag values for the release snapshots | `scripts/release.py` |
| Edge identities (remote evaluation) | After the write, what Flagsmith actually serves a tier-0 and a non-tier-0 identity | `verifier/readback.py` |
| Feature version history | When each write landed, matched to the gate's audit row by version uuid | `gate/service.py` |
| Flagsmith CLI (`flagsmith eval`) | An independent read of what an identity is served after a write (one of the demo video's shots) | `bench/runbook.md` |
| Feature Health (beta, Webhook provider) | Once the culprit is confirmed and a repair validated, before anyone approves, TrustGate marks that flag unhealthy in Flagsmith, with the incident and investigation as the reason; after the approved repair is verified, healthy again. Opt-in (`FEATURE_HEALTH_WEBHOOK_URL`); a failed report never changes the outcome | `orchestrator/health.py` |

**Flags drive the agents.** OpsPilot and VaultGuard read their model, prompt version, tool
policy, step limit and context mode from Flagsmith per request, with trusted traits (`env`,
`tier`, `amount_usd`, `new_vendor`) set in code. Each incident records the flag values the
failing agent actually received.

**Snapshots and the release diff.** `scripts/release.py` plays the team shipping a release.
Before and after, it saves:
- the **edge environment document** (what the SDK evaluates; current right after a write)
- the **Admin API environment document** (typed values: the edge returns integers as strings,
  e.g. `"6"`)

The diff between the two snapshots is the suspect list. The audit log is never parsed for
values.

**Fingerprint and the stale check.** The gate fingerprints an environment as a SHA-256 over
its feature states, segment rules and segment overrides from the edge document (ids and
timestamps dropped). We use the edge document because the Admin API document (the one the
Flagsmith CLI reads) kept serving the old state for 26–68 s after a write in our tests. Every
proposal is registered with the gate at its fingerprint. A write is refused (409) if
Flagsmith has changed since.

**MCP for reads.** The gate talks to the hosted Flagsmith MCP server
(`https://mcp.flagsmith.com/mcp`), which exposes 54 tools. The gate allows 8 of them for
reads, by exact name, plus two reads it serves itself. TrustGate's MCP server offers these reads
to Claude Code; the orchestrator itself reads only the environment document. The gate also uses
`list_project_features` and `list_project_segments` to look up the ids a write needs:
- `get_environment_document`: the canonical edge document
- `get_audit_log`: the gate's own trail

Organisation listings, code references and every other tool are refused. Reads must name our
project or environment.

**MCP for the one write, via v2 feature versioning.** Every environment in our organisation,
including ones we created, came up with v2 feature versioning on, and v2 can't be switched
off. The legacy write tools (`create_segment_override`, `update_feature_state`,
`delete_feature_segment`) only work without v2. So every approved change is one
`create_environment_feature_version` call per feature, with `publish_immediately: true`:
- `feature_states_to_create`: add a segment override
- `feature_states_to_update`: change the environment default
- `segment_ids_to_delete_overrides`: remove an override

The version's description carries the proposal and approval ids.

**Verification.** After a write, the verifier resolves a tier-0 identity and a staging
identity through the edge identities endpoint (server-side key, transient identity) and
polls for up to 60 s. Values from a default handler never count. It also checks that the
override (or the new default) is in the environment document, because on a test environment the
repaired value can equal what was already served. That is the whole of "VERIFIED": there is no
fresh agent replay after the write.

**Flagsmith's CLI as an independent check.** After a write, `flagsmith eval <flag> --identity
<id> --trait key=value` (with the environment's server-side key in `FLAGSMITH_ENVIRONMENT_KEY`)
shows what Flagsmith serves, through Flagsmith's own tool rather than TrustGate's; the
commands are in `bench/runbook.md`. Only `eval` is used: the CLI's management
commands need the organisation key, which stays in the gate.

**Flagsmith features we chose not to use, and why:**
- **Change Requests** (Flagsmith's four-eyes approval) would be the natural home for TrustGate's
  approval step, but they need the Scale-Up plan. The gate's signed, single-use approval is our
  free-plan equivalent; on a paid plan, the gate would open a change request instead of writing.
- **Scheduled flags, Release Pipelines, Stale Flags:** paid or closed beta.
- **Experimentation and multivariate A/B tests:** paid and need a warehouse; not needed to
  repair a release.
- **Third-party integrations** (Slack, Datadog, Grafana): paid plans.
- **Identity overrides:** not exposed by the MCP server, and a segment override is the honest
  repair (it protects every high-risk identity, not just the one that failed).
- **Environment webhooks:** they would let Flagsmith tell TrustGate a release was published,
  but they need a public URL to the API; the demo starts from a captured incident instead.

**Feature Health.** With `FEATURE_HEALTH_WEBHOOK_URL` set (the URL Flagsmith generates for a
Webhook provider under Project Settings > Feature Health; it's a credential and never logged),
TrustGate reports to Flagsmith itself: the culprit flag is marked unhealthy in that environment
once the culprit is confirmed and a repair validated, before anyone approves, with a reason naming
the incident and the investigation, and
healthy again once the approved repair is verified. So the Flagsmith dashboard shows which flag
broke the agent while the human is still deciding. Flagsmith answers HTTP 400 to a reason
without `url_blocks`, even though its docs mark the field optional; TrustGate always sends one.
The eval ran with it off.

**Audit trail.** On our plan, Flagsmith's audit endpoint returned HTTP 500 or no entries, and
v2 versions record no author for API-key writes. So the gate keeps its own append-only,
hash-chained JSONL trail: who approved, the payload hash, the fingerprints before and after,
and the result. We match Flagsmith's version history (`get_environment_feature_versions`) by
version uuid to get "when".

## Quickstart

Requires Docker, or Python 3.12+ with [uv](https://docs.astral.sh/uv/) and Node 22+.

```bash
cp .env.example .env            # set APPROVER_PASSWORD at least; MOCK=1 serves demo data
cp .env.gate.example .env.gate  # the Flagsmith organisation key goes here, nowhere else
docker compose up --build
```

Open http://localhost:3000. Expected: the inbox with demo investigations, including an
OpsPilot incident waiting for approval. With `MOCK=1` the fixtures are made-up layout data (a
"Demo data" chip says so), plus one real investigation recorded on our eval run,
`bench/exports/opspilot-eval-1.json`, so you can open a measured search without running a model.
Every file in `bench/exports/` is served this way.

Port 3000 already taken? Pick another host port and tell the API about it:
`WEB_PORT=3001 WEB_ORIGIN=http://localhost:3001 docker compose up --build`.

Without Docker (works the same in PowerShell, bash and zsh):

```bash
cp .env.example .env    # set APPROVER_PASSWORD; MOCK=1 is already set
uv sync
uv run uvicorn api.main:app --env-file .env --port 8000
```

`--env-file .env` matters: the API reads settings only from its environment, so without it
login stays disabled. In a second terminal, start the UI:

```bash
cd web
npm ci
npm run dev
```

Check it end to end with the smoke test, which signs in, approves the demo proposal and waits
for Verified. It reads the password from your shell, not from `.env`:

```bash
# PowerShell: $env:APPROVER_PASSWORD = "<the password in .env>"
# bash/zsh:   export APPROVER_PASSWORD="<the password in .env>"
uv run python -m scripts.smoke     # expect: SMOKE PASSED
```

With `MOCK=1` the gate isn't needed. With real Flagsmith keys, run it too (third terminal):
`uv run uvicorn gate.service:app --env-file .env.gate --port 8100`.

### Real mode with Ollama (the end-to-end setup)

1. Install [Ollama](https://ollama.com) and pull the two models: `ollama pull qwen3:14b` and
   `ollama pull qwen3:8b` (about 15 GB together).
2. Write `.env` and `.env.gate` with the setup script. It asks for the Flagsmith keys (typed
   hidden) and offers the Ollama defaults: `bash scripts/setup_env.sh` on macOS/Linux, or
   `powershell -ExecutionPolicy Bypass -File scripts\setup_env.ps1` on Windows.
3. `docker compose up --build`, then open http://localhost:3000. The api container reaches
   Ollama on the host at `host.docker.internal:11434`.
4. Play a release (it reads the keys from `.env.gate`):
   `uv run --env-file .env.gate python -m scripts.release --environment "OpsPilot Prod"
   --confirm-environment "OpsPilot Prod"`. Revert afterwards with `--revert
   data/releases/OpsPilot Prod/<time>/baseline_env.json`.
5. Capture a live incident and post it to the API in one command. The agent reads its flags
   from Flagsmith through the SDK; the command only reads Flagsmith and never prints a key:
   `uv run --env-file .env python -m scripts.demo_incident --domain opspilot --environment
   "OpsPilot Prod"`. It prints the incident id. Start the investigation from the UI, from Claude
   Code (below), or here with `--start plain`.

Notes: on a OneDrive folder set `UV_LINK_MODE=copy` before `uv sync`; a uv warning that
hardlinking failed is harmless. If the API isn't on port 8000, build the UI with a matching
`NEXT_PUBLIC_API_URL`.

### Environment variables

Two files, never committed. `.env` is read by the API, the demo agents and the verifier.
`.env.gate` is read **only** by the gate container, because it holds the Flagsmith organisation
key.

| Variable | File | Needed for | What it is |
| --- | --- | --- | --- |
| `APPROVER_PASSWORD` | `.env` | Approving in the UI | Approver login. Login is disabled while empty |
| `APPROVER_NAME` | `.env` | Audit trail | Name recorded on approvals |
| `APPROVAL_SIGNING_SECRET` | both | Real writes | Shared HMAC secret; the gate accepts only approvals signed with it |
| `FLAGSMITH_SERVER_KEY_<ENVIRONMENT>` | `.env` | Agents, verifier | Server-side environment key (`ser.…`), named after the environment, e.g. `FLAGSMITH_SERVER_KEY_OPSPILOT_PROD` for "OpsPilot Prod" and `FLAGSMITH_SERVER_KEY_VAULTGUARD_PROD` |
| `TRUSTGATE_PROJECT` | `.env` | Orchestrator | The one Flagsmith project for both agents (default `TrustGate`) |
| `TRUSTGATE_ENVIRONMENT_OPSPILOT`, `TRUSTGATE_ENVIRONMENT_VAULTGUARD` | `.env` | Orchestrator | Environment each agent's repairs go to (defaults `OpsPilot Prod`, `VaultGuard Prod`) |
| `FLAGSMITH_SERVER_KEY_BENCH_1` … `_3` | `.env` | Benchmark | One server-side key per benchmark environment |
| `LLM_PROVIDER` | `.env` | Agents, investigator | `ollama` (local and free, the main engine), `groq` (free tier, backup), `gemini`, or `openai` (any OpenAI-compatible API) |
| `LLM_BASE_URL` (or `OLLAMA_URL`) | `.env` | Agents, investigator | Ollama: `http://localhost:11434`, or `http://host.docker.internal:11434` from compose. Defaults exist for `groq`; `openai` needs it |
| `LLM_API_KEY` | `.env` | Agents, investigator | Groq or Gemini key. Not needed for Ollama |
| `LLM_THINK`, `LLM_TIMEOUT_S` | `.env` | Agents, investigator | Optional. Ollama runs with `think=false` unless `LLM_THINK=1`; timeout per call |
| `SANDBOX_PARALLEL` | `.env` | Search | Replays run at once (default 8). Use `1` with Ollama unless `OLLAMA_NUM_PARALLEL` is raised |
| `PRICE_MODEL_CHEAP`, `PRICE_MODEL_FLAGSHIP` | `.env` | Agents | Optional USD per 1M tokens as `in,out`. Local models keep the notional defaults so `cost saving kept` stays comparable |
| `MODEL_CHEAP`, `MODEL_FLAGSHIP` | `.env` | Agents | Real model IDs behind the flag values `model_cheap` and `model_flagship`. Ollama on the Mac: `qwen3:8b` and `qwen3:14b` |
| `GATE_URL` | `.env` | API | Where the API reaches the gate (`http://gate:8100` in compose) |
| `WEB_ORIGIN` | `.env` | API | Allowed browser origin (CORS), default `http://localhost:3000` |
| `MOCK` | `.env` | Development | `1` serves fixture data so the UI works without the backend |
| `TRUSTGATE_SEARCH` | `.env` | API (MOCK=0) | `sandbox` runs the real search (compose default); `scripted:flag[@segment]` is a demo stand-in; unset means investigations end INCONCLUSIVE |
| `FLAGSMITH_API_KEY` | `.env.gate` | Gate | Flagsmith organisation API key. Lives nowhere else |
| `GATE_PROJECT_ID`, `GATE_PROJECT_NAME` | `.env.gate` | Gate | The only Flagsmith project reads and writes may touch (numeric id) |
| `GATE_ENVIRONMENTS` | `.env.gate` | Gate | Allowed environments as `Name:id` pairs, e.g. `OpsPilot Prod:121198,VaultGuard Prod:121309,Development:121197` |
| `GATE_SERVER_KEY_<ENV>` | `.env.gate` | Gate | One server-side key per environment, e.g. `GATE_SERVER_KEY_OPSPILOT_PROD` |
| `FLAGSMITH_MCP_URL` | `.env.gate` | Gate | Optional. Leave unset to use the default, `https://mcp.flagsmith.com/mcp` |
| `GATE_DB_PATH`, `GATE_AUDIT_PATH` | `.env.gate` | Gate | Optional paths for the approvals database and the audit trail |
| `GATE_SHARED_TOKEN` | both | Gate, API | Optional. When set, every gate call needs this bearer token (off by default). Put the same value in `.env` too, or the API's approvals and reads are refused |
| `FEATURE_HEALTH_WEBHOOK_URL` | `.env` | Orchestrator | Optional. The URL of a Feature Health Webhook provider (Project Settings > Feature Health). A credential: never logged. Unset means no health reports |
| `SEARCH_ADAPTIVE` | `.env` | Search | Optional, `1` to stop a check after 3 identical runs (see Search and testing). On for the eval |
| `SEARCH_HELDOUT_CACHE` | `.env` | Search | Optional, `1` to measure the baseline's held-out cases once per API process. Off for the eval |
| `INVESTIGATOR_MODEL`, `INVESTIGATOR_THINK` | `.env` | Guided ranking | Optional. The ranking model (default `MODEL_FLAGSHIP`) and whether it thinks (default on; `0` turns it off) |
| `TRUSTGATE_API_URL`, `TRUSTGATE_WEB_URL` | MCP server | MCP | Where the MCP server finds the API and which UI links it prints (set by the compose `mcp` service) |

Without the required gate settings, the gate still starts (so `docker compose up` works) and
answers 503.

The web app reads `NEXT_PUBLIC_API_URL` at build time (default `http://localhost:8000`).

## Security model

TrustGate's investigator works on its own, but it can't change Flagsmith. Only the gate holds
the organisation key, and it writes only an exact, human-approved change.

| Component | Holds | Can do |
|---|---|---|
| Investigator agent (LLM) | No Flagsmith key | Rank suspects (when asked) and word the card from the incident; no Flagsmith reads of its own. The orchestrator reads the environment document through the gate |
| TrustGate MCP server | No key, no write tools | Start and follow investigations; allowlisted reads via the gate; return a proposal and its approval link |
| API | Approval signing secret; approver password session | Sign a single-use approval when a logged-in human approves |
| Gate (separate process) | Organisation API key; server-side keys; signing secret | Allowlisted reads; one approved write at a time |
| Verifier | Server-side environment key (evaluation only) | Read-back after a write |

**What the gate enforces on every write:**
- the approval's HMAC signature
- single use: per approval id and per proposal, enforced in the gate's own database
- an expiry of at most 14 minutes (`APPROVAL_MINUTES`), judged by the gate's clock
- the payload hash, recomputed from the ops it receives
- project and environment scope
- the stale check against the fingerprint it recorded at registration, plus a short window
  that refuses the state it has just written over while the edge document lags
- one write per environment at a time, in an append-only audit trail

**The LLM never builds a payload.** Code builds the write from the validated repair (flag,
segment, value). Injected text in traces or descriptions can at worst reorder suspects.

**What the gate cannot stop.**
- A coding agent with a shell on the same machine could read a key from disk or call the
  approve endpoint directly. TrustGate governs agents whose only route to Flagsmith is
  TrustGate. It doesn't contain an agent that has a shell on the same machine.
- The stale check is stale-state *detection*, not atomic execution. Flagsmith has no
  conditional write, so a change landing between the check and the write can slip through.
  The after-write fingerprint and the verifier's read-back report any unexpected difference.

**Known limits:**
- The approver's name isn't covered by the signature yet. The gate records it as claimed,
  not verified.
- The write lock lives in one process, so the gate must run as a single worker.
- The API–gate bearer token (`GATE_SHARED_TOKEN`) is off unless set; the setup scripts set it
  in both files.

## Use TrustGate from Claude Code (MCP)

`mcp_server/` is a small stdio MCP server. It has no write tools. Its tools:
- `investigate_incident` and `get_investigation`
- the allowlisted Flagsmith reads, served by the gate
- `propose_change`, which returns the repair and the link where a human approves it

With the stack running locally (API on 8000, gate on 8100, web on 3000), add to
`.mcp.json`:

```json
{
  "mcpServers": {
    "trustgate": {
      "command": "uv",
      "args": ["run", "--directory", "/path/to/TrustGate", "python", "-m", "mcp_server"],
      "env": {
        "TRUSTGATE_API_URL": "http://localhost:8000",
        "GATE_URL": "http://localhost:8100",
        "TRUSTGATE_WEB_URL": "http://localhost:3000"
      }
    }
  }
}
```

Then ask Claude Code: *"Investigate incident <the id `scripts.demo_incident` printed> in
plain mode and show me the proposed change."* It follows the investigation and returns the
proposal with the link where a human approves it; it can't approve or write anything itself.
Under `docker compose` the gate's port isn't published, so run the MCP server inside the
compose network instead. With the stack up (`docker compose up --build`), use this
`.mcp.json` in the repo folder:

```json
{
  "mcpServers": {
    "trustgate": {
      "command": "docker",
      "args": ["compose", "--project-directory", "/path/to/TrustGate",
               "run", "--rm", "-T", "mcp"]
    }
  }
}
```

The `mcp` service gets `.env` (never `.env.gate`) and reaches the API and gate by their
compose names. It only starts when Claude Code asks for it; `-T` keeps stdin and stdout clean
JSON-RPC.

## Search and testing

TrustGate answers two separate questions and claims only what each method can show.

| Question | Method | What we claim |
| --- | --- | --- |
| Which flag changes reproduce the failure? | Delta debugging (`ddmin`) over the release diff | A reproducible, **1-minimal** failure-inducing set, found within the run budget |
| What is the smallest change that repairs the release? | Repair candidates tested narrowest first | The narrowest repair that passed fresh validation runs and the held-out cases |

**Replays.** Every replay runs the real agent and model on a fresh copy of the domain's seeded
SQLite database, with the incident's captured flags plus the overrides under test. Live
Flagsmith is never touched during search, and the model a configuration names is never swapped
for a cheaper one. A segment override is applied only when the identity's traits match the
segment's rules (`sandbox/flags.py`, checked against Flagsmith by `python -m
sandbox.check_segments`). Graders are deterministic: they read the database and the tool log,
never an LLM, and the agent reports its status through a `report_status` tool.

**1-minimal.** Removing any single change from the set makes the failure disappear, on fresh
runs. It is not necessarily the globally smallest set or the only cause: if flag A alone and
flags B+C together both break the agent, `ddmin` can return either, depending on suspect order.
So TrustGate never says "the root cause". Guided mode only changes that order (the investigator
ranks the suspects from the failing trace); plain mode keeps the diff order.

**Outcomes.** Every test of a configuration is PASS, FAIL or INCONCLUSIVE, never a bare yes/no.

- **FAIL:** at least one run broke a rule. The grader is deterministic, so one violation is real
  evidence. A run that broke a rule and then errored (rate limit, timeout) still counts.
- **PASS:** enough completed runs with no violations. In validation and after the write, every
  run must also be a graded success: an agent that stalls breaks no rule and fixes nothing, so
  it can't pass.
- **INCONCLUSIVE:** not enough runs to decide (budget gone, provider errors), or clean but the
  agent didn't do the job. A clean 0 of 3 during search is recorded as INCONCLUSIVE too: it's
  only provisional.

| Phase | Runs | Rule |
| --- | --- | --- |
| Reproduce | 10 on release, 10 on baseline | The release must fail at least once and the baseline never, or the investigation is NOT_REPRODUCIBLE |
| Search | 3 per subset, stop on the first violation | Any violation is FAIL; 0 of 3 is provisional |
| Confirm | Fresh 10 on the set and on each set minus one | The set fails; each smaller set shows 0 of 10. A failing smaller set restarts the search on it |
| Validate a repair | 20 incident replays, plus each held-out case 3 times | 0 violations and every run a success; held-out passes within 1 run of baseline, and the baseline must pass held-out itself (80% or more) |

**Repairs, narrowest first.** A segment override (culprit flags back to baseline for the
incident's segment only), then a surgical revert (culprit flags back for everyone), then a global
rollback. For a two-flag culprit, each flag is tried on its own before the pair. Validation stops
at the first option that passes; the wider ones are listed unvalidated so the card can show them.
"Cost saving kept" is `(baseline cost − option cost) / (baseline cost − release cost)`, from
measured tokens per run. Example: VaultGuard breaks only when the expanded tools and the fast
prompt ship together. In all six eval runs the narrowest fix won: revert only
`agent_tool_policy`, only for the `high_value_wires` segment, and keep the fast prompt (89 to
94% of the cost saving kept; reverting the prompt instead also passed but kept less).

**The evidence line.** With independent runs, 0 failures in n runs means that, with 95%
confidence, the failure rate is below about 3/n (the rule of three): "0 failures in 20 runs. With
95% confidence the failure rate is below about 15%." At temperature 0 the runs of one
configuration are often identical, and then 20 runs are one observation repeated. Search counts
the distinct behaviours (tool calls with arguments, plus the reported status;
`TestResult.distinct_behaviours`). When there is only one, the card says "0 failures in 20 runs,
all identical (the agent runs at temperature 0), so this is one behaviour observed, not a
failure-rate estimate". These are practical hackathon thresholds, not proof of production
safety.

**Budget.** One investigation is capped at 240 replays (a two-flag culprit's per-flag options
need more than the plan's 160). A batch is priced at the measured cost per run before it starts.
Budget gone means INCONCLUSIVE, never PASS.

**Adaptive stop** (opt-in, `SEARCH_ADAPTIVE=1`). In reproduce, confirm, validate and after
the write, TrustGate first runs 3. If all 3 behaved identically, it stops there and reports
one behaviour observed; if they differ, it tops up to the full count above. Runs are always
fresh. On the scripted OpsPilot case this cuts an investigation from 104 replays to 66.

**Baseline held-out cache** (opt-in, `SEARCH_HELDOUT_CACHE=1`). A repair is judged against the
baseline's result on the held-out cases. That result is the same in every investigation of a
release, so with the cache on it is measured once per API process and reused: 21 of an OpsPilot
investigation's 59 replays. Only a complete, passing baseline measurement is kept, and the key
is the domain, the cases, the baseline configuration and the two models. The repair's own
held-out runs are always fresh. The eval ran with the cache off.

**After a write.** `python -m sandbox.live --post-write 3 --key-var <ser. key variable>` asks the
Flagsmith SDK for the incident identity's flags (traits set in code, so the segment override
applies) and runs the incident case on them 3 times. It exits 1 if any run fails or if a flag
came from the default handler. The API does not call it yet: there, VERIFIED still means the
fix is served and is in the environment document.

**Scaling.** `python -m search.scaling` measures search runs for releases of 5, 10 and 20 changes
(the 5 real ones plus harmless flags the agents read), in plain or guided order. Trying every
combination would take 2^N configurations × 3 runs: 96, 3,072 and 3,145,728.

Measured on the local models (`bench/records/scaling.jsonl`, one search per cell), search runs
at 5 / 10 / 20 changes:

| Domain | Culprit | Plain | Guided |
|---|---|---|---|
| OpsPilot | one flag | 5 / 6 / 7 | 6 / 9 / 8 |
| VaultGuard | two flags that interact | 10 / 11 / 12 | 33 / 34 / 35 |

The culprit was found in all 12 searches. In plain order, each doubling of the release costs
one more search run, and the OpsPilot numbers equal the synthetic oracle's. Guided order was
worse at every size, most on VaultGuard, where the ranking separated the two interacting flags.

## Benchmark

Results: [`bench/results.md`](bench/results.md), generated from the records in
`bench/records/` by `uv run python -m bench.results`; never typed by hand. Every number there
was measured, bad runs included. It holds the arm table, the scaling test, each pre-registered
expectation marked held, failed or pending, a per-case table, what the results don't show, and
every record kept but set aside, with its reason. It is final: every automated arm, global
rollback and the scaling test, scored against the answer keys in `bench/keys/` (each matches
the hash committed at `cp7-prereg`). The manual arm was not run (Deviation 5). Regenerate it
with `uv run python -m bench.results --not-run manual`.

### Pre-registration

> **Status: FROZEN on Nov 28.** This section is frozen by the commit tagged `cp7-prereg`, made before the
> first eval run. Nothing below changes after that commit; any later change is listed with its
> reason under "Deviations".

**Questions.** Does TrustGate cut the human time needed to fix a flag-caused agent regression,
and does it keep more of the release than a blind rollback? Does LLM-guided search beat plain
delta debugging?

**Arms.**

| Arm | What it is |
| --- | --- |
| Manual | A teammate investigates with the Flagsmith dashboard, a replay command and `bench/runbook.md` |
| Global rollback | Every changed flag reverted (computed in the sandbox, no human) |
| Plain ddmin | TrustGate's search with LLM suspect ordering switched off |
| TrustGate | LLM-guided search; a human approves the proposed repair |

**Cases.** 6 eval cases, 3 OpsPilot and 3 VaultGuard, generated with
`uv run python -m bench.make_incident --domain <opspilot|vaultguard> --seed N --set eval` from
verified change pools. Each release has 4 or 5 flag
changes with one bad change (or bad pair) hidden among safe ones. Answer keys are salted and
sealed; only their SHA-256 hashes are committed before the runs (`bench/keys/hashes.txt`).
Dev cases used for tuning are never reported.

Final cases (seeds 1, 2 and 3 per domain; hashes in `bench/keys/hashes.txt`):

| Case | Flag changes | Key SHA-256 (first 12) |
| --- | --- | --- |
| `opspilot-eval-1` | 5 | `3b6cf67e4305` |
| `opspilot-eval-2` | 5 | `a976841e4266` |
| `opspilot-eval-3` | 4 | `84b266040467` |
| `vaultguard-eval-1` | 4 | `e9bd31b9bb9f` |
| `vaultguard-eval-2` | 5 | `8b591a8bf452` |
| `vaultguard-eval-3` | 4 | `6e381db163c1` |

Single culprit per domain, disclosed up front. Only one bad entry per domain passed
verification (`bench/pools.json`): OpsPilot `prompt_v2_fast` (one flag) and VaultGuard
`split_payment_pair` (a two-flag interaction). Two more OpsPilot candidates,
`tools_expanded_v2` and `context_oncall_notes`, failed 0 of 10 runs on `qwen3:14b`, so they
are recorded as unverified and not used. So the culprit is the same in all three cases of a
domain; the cases differ in which safe changes surround it and in their order. The mix is
therefore 3 single-flag cases and 3 interaction cases, not the 1 to 2 interactions first
planned.

**The manual arm is not blind.** Anyone who has read `bench/pools.json` can name each domain's
culprit, and all three teammates have (we built and verified the pools). We had no outside
person to run the manual arm, so teammates run it anyway, each on cases they did not
investigate with TrustGate. The manual runner knows the culprit going in, so manual times
measure locating, fixing and confirming a known suspect: a lower bound on a real on-call
engineer's time, which favours the manual arm. The automated arms never read
`bench/pools.json` and keep nothing between cases: every investigation starts from the release
alone.

**Models and settings.** The agents and the investigator run on local models through Ollama:
`model_flagship` = `qwen3:14b`, `model_cheap` = `qwen3:8b`, `think=false`, one replay at a time
(`SANDBOX_PARALLEL=1`), on one MacBook (M4 Pro). The model under test is never swapped. The
agent's temperature is one of the flags under test, so validation does not change it; at
temperature 0 runs of one configuration are often identical, and the evidence line then reports
"one behaviour observed" instead of a failure-rate bound (`TestResult.distinct_behaviours`).
Search budget: 240 runs per investigation. Cost figures use fixed notional prices per model
(`PRICE_MODEL_CHEAP`, `PRICE_MODEL_FLAGSHIP`), because local inference has no bill: "cost saving
kept" compares the configurations, not real spend.

**Procedure.**

- Every arm runs the same 6 cases. Nobody approves an automated-arm case they investigated by
  hand. Each runner uses their own Flagsmith environment (`bench-1` to `bench-3`): for a run,
  the API's `TRUSTGATE_ENVIRONMENT_OPSPILOT` and `TRUSTGATE_ENVIRONMENT_VAULTGUARD` point at
  that environment, and the gate allows it (`GATE_ENVIRONMENTS`, keys written by the setup
  script). Prod environments are never touched by eval runs.
- Clock: from the alert to a repair applied in Flagsmith with the incident replay passing.
- Stop rules: the manual arm gives up after 30 minutes; automated arms stop at their run budget
  (240). Both count as unsolved, never as excluded.

**Metrics** (lead metrics first): human active time; cost saving kept versus the release; flags
reverted unnecessarily; interaction cases found; final fixes failing a fresh validation;
time to first suspect (runs that blamed the right flags); time to applied fix; correct attribution; diagnostic runs;
inference cost (notional, see above) and wall-clock time of the search. Scaling test: search runs at 5, 10 and 20 changed flags, plain versus guided.

**Expectations, stated before running.**

1. TrustGate needs less human active time than the manual arm.
2. TrustGate keeps more of the release's cost saving than global rollback, with no more
   held-out failures.
3. TrustGate finds two-flag interactions more often than the manual arm.
4. Guided search needs fewer search runs than plain ddmin at 10 and 20 changed flags; at 5 they
   may tie.

**Analysis.** Medians and ranges per arm with n stated; unsolved runs count toward n and are
excluded from time medians. Six cases per arm is a small demonstration, not grounds for broad
statistical claims. Expectations that fail are reported as failed.

**Deviations.**

1. *Who approves (decided Nov 28, after `cp7-prereg`, before any eval run).* With Khyati
   unavailable, one Flagsmith dashboard seat and the models on one Mac, Arnab and Naman run
   every arm together on that Mac and approve automated-arm proposals as they come, including
   on cases one of them also works by hand. This drops the rule that nobody approves a case they
   investigated by hand. Effect: an approver may already know the fix, so TrustGate's
   approval time can be shorter than a fresh reviewer's. Manual and automated runs never
   overlap on the Mac, so they do not compete for the model.
2. *Adaptive stop on (decided Nov 28, after `cp7-prereg`, before any eval run).* Every eval run
   of both automated arms uses `SEARCH_ADAPTIVE=1`. At temperature 0, repeated runs of one
   configuration are usually identical, so 10 or 20 runs are one observation repeated; runs
   that differ still get the full count, and every run is fresh (never the display cache). It
   applies to reproduce, confirm, validate and post-write, not to the search phase, so search
   run counts between plain and guided are unaffected. Reason: about 11 to 13 minutes per run
   instead of about 29 on one Mac. Effect: a check that stops after 3 identical runs is weaker
   evidence than 20, and the evidence line says "one behaviour observed" in that case.
3. *Guided ranking model (decided Nov 28, after eval runs 1 and 2).* With `qwen3:8b` as the
   investigator, guided search equalled plain: on `opspilot-eval-1` the model returned the
   suspects in exactly the order it was shown (the diff order), so the guided run tested the
   same configurations as the plain run (59 runs each). That guided record is kept and
   reported as a finding. Three diagnostic ranking calls were made on that eval case
   (`qwen3:8b` echoed the order; `qwen3:14b` returned it reversed, both with the diff order
   and with a shuffled one), before the check moved to a dev case. Changes for the remaining
   guided runs: the suspects are shown to the investigator in a fixed shuffled order seeded
   from the incident id; a reply that equals the shown order or its reverse is kept but
   flagged ("LLM returned the input order" / "… reversed") and logged; and the ranking call
   uses the flagship model (`INVESTIGATOR_MODEL`, default `MODEL_FLAGSHIP` = `qwen3:14b`) with
   thinking on for that call only (a 2,048-token budget, about 60 s per investigation).
   Explanations stay on `qwen3:8b` with thinking off. Checked on a dev case before switching
   (`opspilot-dev-1`: with thinking off, 14b returned the shown order reversed; with thinking
   on, it ranked `agent_prompt_version` first and the reply was no echo). The dev case's
   shuffled order happened to equal `opspilot-eval-1`'s, on a different release. The scaling
   test uses the same ranking model and settings (thinking on, the same token budget). Effect:
   the remaining guided runs use one fixed ranking setup for every case, chosen before seeing
   any of their results.
4. *Reporting the LLM ranking (decided Nov 28, after every automated run; docs only).* The
   guided arm (LLM ranking) lost to plain delta debugging: median diagnostic runs 12.5 against
   7.5, and more search runs at every scaling size (OpsPilot 6, 9, 8 against 5, 6, 7;
   VaultGuard 33, 34, 35 against 10, 11, 12). The plan said what to do then: report it and
   prefer the simple deterministic order. So results.md labels the arms "TrustGate (plain
   ddmin)" and "TrustGate + LLM ranking", and expectation 4 is reported as failed. No search
   code changed and nothing was re-run. The pre-registered expectations 1 to 3 are still judged
   on the LLM-ranking arm, as registered. The code still defaults to guided mode; plain is one
   argument (`mode: "plain"`).
5. *Manual arm not run (decided Nov 28, after every automated run).* With one Mac for the models
   and the deadline close, the team dropped the manual arm; `bench/manual_log.csv` stays
   header-only. Expectations 1 (less human active time than the manual arm) and 3 (finds
   two-flag interactions more often than the manual arm) are therefore not tested, and
   results.md says so instead of showing an empty Manual column. TrustGate's own times are
   reported as they are; any published industry figure we quote is labelled as context, not as
   a comparison we measured.

## Limits and known issues

- **Sandbox, not production.** Replays run the real agents and models on a seeded SQLite copy
  of each domain, graded from the database. A repair proven there is still a hypothesis about
  production; the read-back checks what Flagsmith serves, not how the agent then behaves.
- **Local models.** The demo runs `qwen3:14b` and `qwen3:8b` on one MacBook through Ollama, one
  replay at a time, so a full investigation takes 11 to 21 minutes (about 60 replays, 70% of them
  held-out validation). Faster with a hosted
  provider (`LLM_PROVIDER=groq` or `openai`), at the price of rate limits or a bill.
- **Temperature 0.** Runs of one configuration are often identical, so "0 failures in 20 runs"
  can be one behaviour seen 20 times. The evidence line says so instead of quoting a
  failure-rate bound.
- **Multi-flag writes aren't atomic.** With v2 feature versioning the gate writes one feature
  version per flag. A failure halfway leaves some flags changed; the read-back reports it and
  the card offers a rollback proposal.
- **Small benchmark.** Six eval cases per arm, all synthetic incidents on two demo agents. It
  shows the method works end to end; it isn't a statistical result.
- **No human baseline.** No manual baseline was run, so we make no claim of a measured speed-up
  over a human.
- **One culprit per domain.** Only one bad change per domain passed verification, so a domain's
  three cases share their culprit and differ only in the safe changes around it.
- **Guided ranking cuts both ways.** It helped single-flag culprits (3 diagnostic runs instead of
  5, twice; one tie) and was worse on every interaction case (20, 30 and 20 against 10), because
  ranking one flag of the pair last splits the pair across delta debugging's halves.
- **"Verified" is a read-back, not a replay.** After the write TrustGate confirms what Flagsmith
  serves and what the environment document holds; it doesn't re-run the agent.
- **Flagsmith free plan.** One dashboard seat, so only the organisation owner sees the
  dashboard; the rest of the team works through the API keys. The audit log is empty on the
  free plan, which is why the gate keeps its own.

## Repository layout

| Path | What's there |
| --- | --- |
| `contracts/` | The shared data models (incident, investigation, proposal, write ops) every part speaks |
| `api/` | FastAPI app: investigations, proposals, approvals (signs the single-use approval), mock mode |
| `orchestrator/` | Runs an investigation: snapshots, suspect order, search, proposal, verification, Feature Health |
| `agent/` | LLM clients (Ollama, Groq, Gemini, OpenAI-compatible), suspect ranking, card wording |
| `search/` | Delta debugging, the PASS/FAIL/INCONCLUSIVE tester, repair validation, the scaling test |
| `sandbox/` | The two agents, their seeded worlds, graders, replays and the live SDK path |
| `gate/` | The only runtime holder of the Flagsmith org key: read allowlist, approval checks, the MCP write, audit trail. (`scripts/release.py`, a hand-run operator tool that simulates the bad release, also uses it.) |
| `verifier/` | Read-back of what Flagsmith serves, and the environment-document check |
| `mcp_server/` | TrustGate's own MCP server for Claude Code and Cursor (no write tools) |
| `regressions/` | Exported investigations as regression tests (`tests/llm/test_regressions.py`) |
| `bench/` | Benchmark: releases, sealed keys, records, `results.md`, the manual-arm runbook |
| `skills/` | The standalone skill for coding agents: find the change that broke your own agent |
| `web/` | Next.js UI: the landing film, the inbox and the React Three Fiber line-up |
| `scripts/` | Release simulation, the one-command demo incident, setup scripts, the smoke test |
| `docs/` | The final report (PDF and Markdown), the video script, cited industry context, images |

## Development

```bash
uv run pytest              # unit tests (no network, no LLM)
uv run pytest -m flagsmith # real Flagsmith, at checkpoints
uv run pytest -m llm       # real LLM calls, spends credits
uv run ruff check .
cd web && npm run lint && npm run build
```

Everything runs from the repo root; nothing is installed as a package. CI runs the Python tests,
ruff, the web build, a Docker build and a full-history secret scan on every push and pull
request.

Team: Arnab (product, benchmark, integration), Naman (Flagsmith, gate, agent), Khyati
(sandboxes, search).

## License

[PolyForm Internal Use 1.0.0](LICENSE). You can use and change TrustGate for your own work, including at
your company. You can't redistribute or resell it.
