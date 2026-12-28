# Getting values from flag tools and applying a change

Menus, commands and plan limits change. This file covers the ideas that decide whether you get the right values. For exact clicks or API calls, check that tool's own docs or its MCP server or CLI. Do not guess an endpoint.

## Getting the good and bad values

What matters is **what the failing request was served**, not the flag's default. Targeting rules, segments and rollouts can give one user a different value. Look in this order:

1. The trace or log of the failing request, if it recorded the flag values.
2. The tool's evaluation or preview for the same user and attributes.
3. The flag's current rules, worked out by hand for that user. Tell the user you did this.

For the good values, use a trace from before the release. If there is none, use the tool's change history or audit log, or a config file in git from before the release.

Then:
- Write both sets as JSON, one entry per setting: `{"agent_model": "small", "agent_tools": "expanded"}`.
- If a flag has both an on/off state and a value, record both, such as `agent_tools.enabled` and `agent_tools.value`. A changed state is a change.
- Keep the types the same in both files. `6` and `"6"` would show up as a change that did not happen.
- Include only flags the agent reads.
- Use a read-only key or the user's own signed-in session. Never print a key.

Ask about percentage rollouts. If the failing user was in a partial rollout, use the value that user got.

## Applying an approved change

Only after the user has said yes to the exact change. Whatever the tool:

1. Read the current values again. If they no longer match the bad config, stop. Something changed since the tests.
2. Write down the current state, so it can be put back.
3. Check that you are in the right project and **environment**.
4. Change only the approved settings, for the approved group.
5. Read the value back for one user inside the group and one outside it.

If the tool has its own approval or review step, use it. Do not look for a way around it. If you do not have write access, give the user the exact flag, group and value to enter.

A **segment repair** gives the old value to one group and leaves everyone else on the release. The group must be the one that was tested. Check its rule against the failing case before you write.

## Flagsmith

- A feature has an on/off state and an optional value, set per environment.
- Segments are groups defined by rules on traits. A segment override gives a feature a different state or value for that segment in one environment.
- An identity override beats a segment override, and a segment override beats the environment default. Check for identity overrides on the failing user.
- If a user is in several segments that override the same feature, the override's priority decides. Check the order.
- **Segment repair:** add an override for the segment on the culprit feature, with the good value and the good on/off state.
- **Targeted repair:** set the environment's own value back to the good one.

## LaunchDarkly

- A flag has a fixed list of variations. Each environment has its own targeting.
- Individual targets come first, then rules from top to bottom, where the first match wins, then the default rule. When targeting is off, everyone gets the off variation.
- **Segment repair:** add a rule for the segment that serves the good variation, placed above any other rule that would match those users. If the good value is no longer a variation, it has to be added first, which is a wider change. Tell the user.
- **Targeted repair:** set the rule or default rule that the release changed back to the good variation.

## Unleash

- A flag is switched on per environment and has one or more activation strategies. Strategies can use constraints and segments.
- The flag is on if **any** strategy matches. Adding a strategy can only turn a flag on for more users. To turn it off for one group, the existing strategies must exclude that group.
- Values other than on and off come from variants. Check the docs for how variants work in the user's version before you change them.
- **Segment repair:** first work out whether the good state is on or off, then add or exclude the group to match.

## Statsig

- Feature gates return on or off. Dynamic configs return a JSON value. Experiments can also supply values, so ask which one the agent reads.
- Rules are checked from top to bottom, and the first match decides.
- **Segment repair:** add a rule for the group that returns the good value, above the rules that would match it now.
- Overrides for single user ids are useful for testing. They are not a repair for a group.

## Plain config files and environment variables

- Get the good values from git, for example `git show <good commit>:path/to/config`. Get the bad ones from the version that was deployed when it failed, which may not be the newest commit.
- Convert YAML, TOML or environment settings to JSON for the search. Leave secret entries out. Do not open `.env` files. Ask the user for the non-secret names and values you need.
- For the fix, edit the original file in its own format. Change only the approved settings, and keep comments and layout.
- Plain config usually has no groups, so skip `--segment` unless the user's code already supports a per-group value. Adding that support is a code change and needs its own review.
- The change is live only after the user's normal review and deploy. Do not deploy without being asked.

## Any other tool

Find four things in its docs: how a user's final value is decided, which rule wins when two match, how to limit a value to one group, and how to undo a change. If one is unclear, give the user the exact values and let them enter the change.
