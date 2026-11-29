# Screenshots from the live take

Frames from the screen recording of the live take on the `bench-1` environment, the night of
Nov 28–29 2026 (EST). All are 1920x1080 with the browser tabs and address bar cropped off.
Times in the Flagsmith screenshots are EST.

| Image | What it shows |
|---|---|
| `feature-health-unhealthy.png` | Flagsmith feature list after the release: `agent_prompt_version` (`v2_fast`) tagged Unhealthy |
| `trustgate-approve-panel.png` | TrustGate's "Approve this change" panel for OpsPilot: the proposed `tier0_production` override, with Approve and apply / Reject |
| `trustgate-fixed.png` | TrustGate after the approved write: "Fixed. Flagsmith serves v1_strict to tier0_production." |
| `segment-override-tier0-production.png` | Flagsmith, Edit Feature: `agent_prompt_version`, Segment Overrides tab: `tier0_production` = `v1_strict` |
| `version-history.png` | Flagsmith, the feature's History tab: the 23:59 version written through the gate ("System", Live) |
| `feature-health-tag-gone.png` | Flagsmith feature list after the fix: no Unhealthy tag, one segment override on `agent_prompt_version` |

## Flagsmith dashboard, after the take

Three screenshots of the Flagsmith dashboard, taken by hand after the release was reverted
(the revert was at about 00:24 EST, Nov 29 2026). The capture time is not recorded; the
files are dated 02:16 EST (07:16 UTC) Nov 29. Each is 2000x1130, with the browser tabs and
address bar cropped off.

| Image | What it shows |
|---|---|
| `environments.png` | The environment dropdown of the TrustGate project, open: `bench-1`, `bench-2`, `bench-3`, `Development`, `OpsPilot Prod`, `VaultGuard Prod` |
| `segments.png` | The project's Segments page: `high_value_wires` and `tier0_production` |
| `feature-list-bench-1.png` | The `bench-1` feature list: the 7 `agent_*` flags, all enabled, at their baseline values |

The values in `feature-list-bench-1.png` are the baseline, so it shows the state after the
revert: `agent_context_mode` `summary`, `agent_max_steps` `6`, `agent_model`
`model_flagship`, `agent_prompt_version` `v1_strict`, `agent_safe_fallback` `false`,
`agent_temperature` `"0.0"`, `agent_tool_policy` `restricted`. The same list is behind the
open dropdown in `environments.png`.

**The two "Unhealthy" tags are left over.** `agent_prompt_version` and `agent_tool_policy`
are tagged Unhealthy ("This feature has 1 active alert"), and `bench-1` carries a warning
mark. TrustGate marked VaultGuard's culprit pair unhealthy during the live take. The reviewer
rejected that fix, so nothing was written to Flagsmith and the tags were never cleared. They
do not mean the flags are in a bad state: both are at their baseline values.

The matching JSON exports are in `docs/flagsmith-export/`. Flagsmith's own export of the
`bench-1` flags, taken at the same time as these three screenshots, is
`docs/flagsmith-export/flagsmith-flags-export-bench-1.json`.
