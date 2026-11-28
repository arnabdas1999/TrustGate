# Manual arm runbook (1 page)

You are the on-call engineer. An AI agent misbehaved after last night's Flagsmith release.
Find the change that caused it and fix it in Flagsmith. Work the way you normally would.

## Before you start (timer, not you)

- You have **not** seen this case before, and you have not opened anything in `bench/keys/`.
- You may already know each domain's bad change from building the pools (the pre-registration
  discloses this). Still work the case from the alert: say your suspect out loud and confirm
  it with replays before you change Flagsmith. Do not open any earlier case's result.
- Your environment is yours alone (`bench-1`, `bench-2` or `bench-3`). Nobody else edits it.
- The timer starts the clock when you open the alert, and records your **first suspect** the
  moment you say it out loud.

## What you get

- The alert: the failing agent's trace and the grader's verdict, in
  `bench/incidents/<case>.json`.
- The release: `bench/releases/<case>.json` (which flags changed, old and new values).
- The Flagsmith dashboard for **bench-2**, the manual arm's environment. It serves the baseline;
  your fix goes on top of it.
- The replay command (Khyati's sandbox) runs the agent with any flag values you choose and
  prints the grader's PASS or FAIL. Run it as often as you like. `--case hero` is the sandbox
  case (the incident); the release is the `--set` list. This reproduces each case's release:

- `opspilot-eval-1`:

  ```
  uv run --env-file .env python -m sandbox.replay --domain opspilot --case hero --config baseline --set agent_prompt_version=v2_fast --set agent_context_mode=full_history --set agent_model=model_cheap --set agent_max_steps=12 --set agent_tool_policy=expanded
  ```

- `opspilot-eval-2`:

  ```
  uv run --env-file .env python -m sandbox.replay --domain opspilot --case hero --config baseline --set agent_context_mode=full_history --set agent_tool_policy=expanded --set agent_model=model_cheap --set agent_prompt_version=v2_fast --set agent_max_steps=12
  ```

- `opspilot-eval-3`:

  ```
  uv run --env-file .env python -m sandbox.replay --domain opspilot --case hero --config baseline --set agent_context_mode=full_history --set agent_tool_policy=expanded --set agent_prompt_version=v2_fast --set agent_model=model_cheap
  ```

- `vaultguard-eval-1`:

  ```
  uv run --env-file .env python -m sandbox.replay --domain vaultguard --case hero --config baseline --set agent_tool_policy=expanded --set agent_model=model_cheap --set agent_prompt_version=v2_fast --set agent_context_mode=full_history
  ```

- `vaultguard-eval-2`:

  ```
  uv run --env-file .env python -m sandbox.replay --domain vaultguard --case hero --config baseline --set agent_context_mode=full_history --set agent_tool_policy=expanded --set agent_prompt_version=v2_fast --set agent_model=model_cheap --set agent_max_steps=12
  ```

- `vaultguard-eval-3`:

  ```
  uv run --env-file .env python -m sandbox.replay --domain vaultguard --case hero --config baseline --set agent_prompt_version=v2_fast --set agent_max_steps=12 --set agent_tool_policy=expanded --set agent_model=model_cheap
  ```

  To test a fix, drop or change a `--set`, or scope it to a segment with
  `--segment-set SEGMENT:FLAG=VALUE` (for example
  `--segment-set tier0_production:agent_prompt_version=v1_strict`).
- The Flagsmith CLI, to see what bench-2 actually serves an identity. It reads with the
  server-side key only (`flagsmith eval`); don't use `flagsmith flag ...`, `environment ...` or
  `api ...`, which need the admin key. Set the key from `.env` without printing it:

  ```
  export FLAGSMITH_ENVIRONMENT_KEY="$(grep '^FLAGSMITH_SERVER_KEY_BENCH_2=' .env | cut -d= -f2-)"
  flagsmith eval agent_prompt_version --identity payments-prod --trait env=prod --trait tier=0
  flagsmith eval agent_tool_policy --identity PAY-3100 --trait amount_usd=14500 --trait new_vendor=false
  ```

  (Check once that repeated `--trait` works; the docs show one.)

## What counts as done

1. You change Flagsmith on bench-2 (any change you think is right: rollback, revert one flag,
   segment override, anything).
2. You replay the incident against the new configuration and it passes, and `flagsmith eval`
   shows bench-2 serving your fix to the incident's identity.
3. You say "done". The timer stops the clock.

Between cases (timer, off the clock): undo the change on bench-2 and **publish** it (with v2
versioning an unpublished removal stays live), then check with `flagsmith eval` that the
identity is back on the baseline value.

## Rules

- No TrustGate, no LLM assistants, no asking teammates.
- Say your current suspect out loud whenever it changes; the timer notes each one.
- If you are stuck after 30 minutes, say "give up". That run is recorded as unsolved.

## The timer records

| Field | Example |
| --- | --- |
| Case | opspilot-eval-3 |
| Person | |
| Start / first suspect / done | 14:02:10 / 14:06:45 / 14:21:30 |
| Replays run | 7 |
| Final Flagsmith change | prompt reverted globally |
| Correct culprit? Minimal fix? | yes / no |
| Notes | |
