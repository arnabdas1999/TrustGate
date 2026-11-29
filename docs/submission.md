# Submission text (Toggle Wars, Track 2)

Drafted for pasting into the WeMakeDevs submission form. The demo video link is filled in
(2:53, under the form's 3-minute limit; the 6:36 walkthrough is linked beside it). Every number here is measured (`bench/results.md`); nothing claims a speed-up over a
person, because no manual baseline was run.

## Project name

TrustGate

## Track

Track 2: AI Agents and Feature Flags

## One line

Find the Flagsmith flag change that broke your AI agent, prove the narrowest fix, and write
nothing to Flagsmith until a person approves that exact change.

## Description

Teams ship AI agents whose model, prompt and tools are set by feature flags. When a release flips
several flags at once and the agent starts misbehaving, nobody knows which change did it, and
rolling everything back throws away the changes that were working.

TrustGate is an on-call agent for those agents. It captures exactly what the failing request
received, replays the agent in a sandbox, and uses delta debugging to find the smallest set of
flag changes that still reproduces the failure. It then tests repairs narrowest first and proposes
the smallest one that passes, usually a segment override that protects only the high-risk users
and keeps the rest of the release. The search runs on its own; the write is the one place it stops
and asks a person. A separate gate, at runtime the only holder of the Flagsmith organisation key, writes the
approved change as one Flagsmith feature version through Flagsmith's MCP server, using a signed,
single-use approval, and then reads back what Flagsmith actually serves.

In our pre-registered benchmark (six incidents on two agents, local models, a real Flagsmith test
environment), TrustGate named the right culprit in all 12 automated runs, every repair was one
flag reverted for one segment, and it kept 88.5–100% of each release's cost saving where a global
rollback keeps none. With plain delta debugging it reached a verified fix in 11–14 minutes,
unattended, with under a minute of human attention.

## How we used Flagsmith

- The agents read their model, prompt, tools, step limit and context from Flagsmith on every
  request (server-side SDK, traits set in code).
- A five-flag release is the incident; repairs are segment overrides on `tier0_production` and
  `high_value_wires`.
- Every approved change is a v2 feature version (`create_environment_feature_version`) written
  through Flagsmith's hosted MCP server, with the proposal and approval ids in its description.
- The gate fingerprints the edge environment document to refuse stale writes, and the verifier
  reads back what Flagsmith serves through edge identities.
- Feature Health marks the culprit flag unhealthy while a person decides, and healthy after the
  fix.
- `flagsmith eval` (the Flagsmith CLI) independently confirms what an identity is served.
- TrustGate's own MCP server lets Claude Code start investigations and read Flagsmith through the
  gate's allowlist, with no write tools.

## Links

- Repository: https://github.com/arnabdas1999/TrustGate
- Demo video (2:53): https://youtu.be/auRecGqIVq4
- Full walkthrough (6:36): https://youtu.be/zR3ZMvXmr1Q
- Final report (PDF): https://github.com/arnabdas1999/TrustGate/blob/main/docs/TrustGate-final-report.pdf
- Results: https://github.com/arnabdas1999/TrustGate/blob/main/bench/results.md

## Team

Arnab, Naman and Khyati.

Before submitting: rule 2 says every team member has to be registered on the hackathon page with
a WeMakeDevs account. Check all three are.

---

# GitHub Release notes (v1.0)

**TrustGate v1.0**: the version submitted to Toggle Wars (Track 2).

- Finds the flag change that broke an AI agent by replaying it in a sandbox with delta debugging,
  tests repairs narrowest first, and proposes a segment-scoped fix.
- Writes nothing to Flagsmith until a person approves the exact change; a separate gate holds the
  only organisation key and writes one v2 feature version through Flagsmith's MCP server, then
  reads back what Flagsmith serves.
- Flagsmith Feature Health marks the culprit while a person decides; `flagsmith eval` checks the
  result independently; Claude Code can drive it through TrustGate's MCP server.
- A 3D line-up UI that replays the recorded search, and a pre-registered benchmark with sealed
  answer keys: right culprit in 12 of 12 runs, 88.5–100% of each release kept.

Demo video (2:53): https://youtu.be/auRecGqIVq4 · Full walkthrough (6:36): https://youtu.be/zR3ZMvXmr1Q ·
Final report: `docs/TrustGate-final-report.pdf` (attached) ·
Results: `bench/results.md`.
