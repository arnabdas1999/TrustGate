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

The matching JSON exports are in `docs/flagsmith-export/`.
