# Flagsmith exports from the live take

Read-only exports of the Flagsmith state behind TrustGate's recorded live run on the
`bench-1` environment (project 56664, environment id 121201).

- **Exported:** 2026-11-29, 06:43:59 to about 06:48 UTC (01:43:59 to about 01:48 EST).
- **How it was read:** every file came through TrustGate's own MCP server
  (`docker compose run --rm -T mcp`), which proxies to the gate's `POST /gate/read`. The gate
  checks its read allowlist and project/environment scope and logs each read. Nothing was
  written to Flagsmith, and no Flagsmith key left the gate container.
- **Format:** JSON, 2-space indent, keys sorted. Each file starts with an `_export` block
  naming the read tool, its arguments and the export time.

## The live take (times in UTC, EST in brackets)

| When | What |
|---|---|
| 2026-11-29 04:26:10 (Nov 28, 23:26 EST) | `scripts/release.py` publishes the release on bench-1 (5 flags change; `agent_prompt_version` goes to `v2_fast`) |
| 04:56:55 (23:56 EST) | The gate registers proposal `prop_824f164d9835` (OpsPilot, investigation `inv_a5f42718a89f`) |
| 04:59:14 (23:59 EST) | The gate writes it: one `create_environment_feature_version` call, a segment override `agent_prompt_version = v1_strict` for `tier0_production` (segment 1205876). Approval `appr_a4a9774851fd84a5`, payload hash `f8db3245…`, Flagsmith version `6c6ece3f-720b-4794-8430-61299620d898` |
| 05:18:30 (00:18 EST) | The gate registers proposal `prop_cdfe836fd37a`. No write follows it (see "Missing") |
| 05:24:22 (00:24 EST) | `scripts/release.py` reverts the release on bench-1 |
| 05:32:57 (00:32 EST) | One more `agent_prompt_version` version, created in the Flagsmith dashboard (it has a user id as author, and no TrustGate description) |

**The environment documents show the state after the revert**, not the state during the take:
`agent_prompt_version` is back to `v1_strict` for everyone and there is no segment override.
The state during the take is in `feature-version-states-live-take.json` and in the screenshots
in `docs/images/flagsmith/`.

## Files

| File | Read tool | What it is |
|---|---|---|
| `environment-document-bench-1.json` | `get_environment_document` | The gate's view of bench-1: the 7 `agent_*` flags, both segments with their rules and overrides, and the gate's fingerprint of that state. Post-revert. |
| `environment-document-bench-2.json`, `environment-document-bench-3.json` | `get_environment_document` | The same for bench-2 and bench-3. At export time their views were identical to bench-1. |
| `feature-versions-bench-1.json` | `get_environment_feature_versions` (once per flag) | Flagsmith's v2 version history on bench-1 for the 7 flags, newest first: 22 versions of `agent_prompt_version`, 16 of `agent_tool_policy`, 4 each of `agent_model`, `agent_max_steps`, `agent_context_mode`, 2 each of `agent_temperature`, `agent_safe_fallback`. Flagsmith records no author for API-key writes, so `created_by` is null for TrustGate's and release.py's versions; the `description` tells them apart. |
| `feature-version-states-live-take.json` | `get_environment_feature_version_states` | The feature states inside the version the gate wrote at 04:59 UTC: the environment default `v2_fast` plus the `tier0_production` override `v1_strict`. |
| `segments.json` | `get_project_segment` (once per segment) | Definitions of `tier0_production` (id 1205876) and `high_value_wires` (id 1206341). |
| `environments.json` | `list_project_environments` | The project's 6 environments (all on v2 feature versioning). Client-side keys redacted. |
| `gate-audit-live-take.json` | `get_audit_log` | The gate's audit entries from 04:26 to 05:34 UTC: reads, both proposal registrations and the one write, with proposal id, approval id, payload hash, fingerprints before and after, and the Flagsmith version uuid. `flagsmith_versions_not_written_by_trustgate` lists the Flagsmith versions in the same window that the gate did not write (the release, the revert and the dashboard edit). |
| `gate-audit-full.json` | `get_audit_log` | The gate's whole append-only trail up to the export (120 entries: 101 reads, 3 refusals, 16 writes since Nov 27), merged with Flagsmith's version times. `outside_trustgate` holds the versions whose uuid is not in the gate's log. Each line carries `prev_hash`, the SHA-256 of the line before it. |

## Flagsmith's own export

`flagsmith-flags-export-bench-1.json` did not come through the gate. It is Flagsmith's own
flag export of `bench-1`, downloaded by hand from the Flagsmith dashboard, and it has no
`_export` block. It is the downloaded file re-indented (2 spaces), with keys and order as
Flagsmith wrote them.

- **Exported:** the file carries no export time. Its file time is 2026-11-29 07:16:51 UTC
  (02:16:51 EST), which is when the file was saved here, so the export is from then or
  earlier.
- **Contents:** a list of the 7 `agent_*` flags. Each entry has `name`, `type`, `value`,
  `initial_value`, `enabled`, `default_enabled`, `is_server_key_only` and `multivariate`
  (empty for all 7). Values only: no segments, overrides, ids or version history.
- **State:** after the revert. All 7 flags are enabled and at their baseline values:
  `agent_prompt_version` `v1_strict`, `agent_model` `model_flagship`, `agent_tool_policy`
  `restricted`, `agent_max_steps` `6`, `agent_context_mode` `summary`, `agent_temperature`
  `"0.0"`, `agent_safe_fallback` `false`. `docs/images/flagsmith/feature-list-bench-1.png`
  shows the same values.
- **Redacted:** nothing. The file holds no keys, ids, tokens, URLs or email addresses.

## Redacted

- `api_key` of each environment in `environments.json` (the client-side environment key),
  replaced with `"<redacted>"`. 6 values. Nothing else matched.
- The export script would also have replaced any field named `environment_api_key`, `key`,
  `secret`, `token`, `email` or `*webhook*`, any value starting with `ser.`, any email address
  and any URL. None of these occurred in the files above.
- The gate's environment document is already a reduced view: it has no environment key,
  webhooks or integrations in it.
- Kept on purpose: numeric Flagsmith ids, version and segment uuids, proposal and approval
  ids (single-use, already spent), and the SHA-256 values (`fingerprint*`, `payload_hash`,
  `prev_hash`). The approver name in the audit is the TrustGate sign-in name.

## Refused or missing

- **No read was refused** by the gate during this export. (The three `refused` entries in
  `gate-audit-full.json` are from Nov 27 and are the gate turning down out-of-scope reads.)
- **The API's investigation records are missing.** `GET /api/investigations/inv_a5f42718a89f`
  and `.../inv_27f4d4dc1163` returned 404 "unknown investigation": the API keeps
  investigations, proposals and its own approve/reject audit entries in memory, and the stack
  was restarted after the take. So these are not in the export:
  - the API's "approved by" entry for the OpsPilot repair. The gate's write entry has the
    approval id and the approver name, and `docs/images/flagsmith/trustgate-fixed.png` shows the same
    payload hash in the UI.
  - the VaultGuard rejection (`inv_27f4d4dc1163`, about 00:20 EST). A rejection never reaches
    the gate, so the gate has no entry for it. What the gate does show is proposal
    `prop_cdfe836fd37a` registered at 05:18:30 UTC with no write after it. That this proposal
    belongs to `inv_27f4d4dc1163` is inferred from the time, not recorded in the export.
- Flagsmith's own audit log is not exported: it is empty on the Free plan, which is why the
  gate keeps its own trail.
