---
name: TrustGate
description: A night line-up of changed flags; the investigator works along the row, a glass gate shuts over the culprit, and one dock beside the scene tells the story a tab at a time.
colors:
  scene: "#0a1024"
  scene-2: "#121a38"
  scene-floor: "#10162e"
  panel: "rgba(12, 17, 38, 0.8)"
  panel-solid: "#0d1329"
  panel-line: "rgba(190, 210, 255, 0.14)"
  panel-line-strong: "rgba(190, 210, 255, 0.26)"
  ink: "#f6f8ff"
  ink-2: "#bcc6e4"
  ink-3: "#8f9bc2"
  amber: "#fbbf24"
  amber-bg: "rgba(251, 191, 36, 0.14)"
  sky: "#5ee6ff"
  sky-bg: "rgba(94, 230, 255, 0.12)"
  green: "#4ade80"
  green-bg: "rgba(74, 222, 128, 0.13)"
  on-green: "#052e16"
  red: "#f87171"
  red-bg: "rgba(248, 113, 113, 0.13)"
  grey-bg: "rgba(195, 207, 223, 0.1)"
  del-bg: "rgba(248, 113, 113, 0.16)"
  del-ink: "#fda4a4"
  ins-bg: "rgba(74, 222, 128, 0.16)"
  ins-ink: "#86efac"
  graphite: "#8b90a0"
  visor: "#050506"
  pad: "#232a45"
  pad-rest: "#7f8bb3"
  gate-glass: "#cdd9f3"
  fixed-ring: "#c9ffdd"
  rim-cool: "#5ee6ff"
  rim-warm: "#ff8a4c"
  cast-1: "#9db4e8"
  cast-2: "#d3dbee"
  cast-3: "#7fa2dc"
  cast-4: "#b6c4e2"
typography:
  film-line:
    fontFamily: "Geist Sans, Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(32px, 4.6vw, 70px)"
    fontWeight: 500
    lineHeight: 0.98
    letterSpacing: "-0.05em"
  display:
    fontFamily: "Geist Sans, Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(26px, 3.1vw, 46px)"
    fontWeight: 500
    lineHeight: 1.06
    letterSpacing: "-0.035em"
  count:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "clamp(64px, 9vw, 132px)"
    fontWeight: 500
    lineHeight: 0.9
    letterSpacing: "-0.05em"
  headline:
    fontFamily: "Geist Sans, Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "27px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist Sans, Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Geist Sans, Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  body-sm:
    fontFamily: "Geist Sans, Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12px"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0"
  mono:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
rounded:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
  dock: "16px"
  full: "999px"
spacing:
  hairline: "1px"
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  gutter: "32px"
  section: "72px"
components:
  button:
    backgroundColor: "rgba(255, 255, 255, 0.06)"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "44px"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.scene}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "44px"
  button-approve:
    backgroundColor: "{colors.green}"
    textColor: "{colors.on-green}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "44px"
  button-reject:
    backgroundColor: "transparent"
    textColor: "{colors.red}"
    rounded: "{rounded.sm}"
    padding: "0 16px"
    height: "44px"
  dock:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dock}"
    padding: "8px 22px 20px"
    width: "520px"
  dock-tab:
    backgroundColor: "transparent"
    textColor: "{colors.ink-3}"
    rounded: "{rounded.md}"
    padding: "0 8px"
    height: "44px"
  dock-tab-on:
    backgroundColor: "rgba(190, 210, 255, 0.1)"
    textColor: "{colors.ink}"
  needs-you-mark:
    backgroundColor: "{colors.amber-bg}"
    textColor: "{colors.amber}"
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "2px 7px"
  status-pill:
    typography: "{typography.label}"
    rounded: "{rounded.xs}"
    padding: "0 8px"
    height: "22px"
  scene-tag:
    backgroundColor: "rgba(10, 16, 36, 0.86)"
    textColor: "{colors.ink}"
    rounded: "{rounded.full}"
    padding: "6px 11px"
  drawer:
    backgroundColor: "{colors.panel-solid}"
    textColor: "{colors.ink}"
    width: "min(900px, 100vw)"
  approve-result:
    backgroundColor: "{colors.green-bg}"
    textColor: "{colors.green}"
    rounded: "{rounded.md}"
    padding: "14px 16px"
---

# Design System: TrustGate

## Overview

**Creative North Star: "The Line-up"**

Every flag a release changed stands in a row as a small graphite robot on its own lit pad, in a night-blue room lit cyan from the left and warm orange from the right. The investigator (a larger robot on a cyan-ringed pedestal) works along the row; a column of cyan light marks whoever is being replayed; the innocent step back, the culprit steps forward under a red ring, and a capsule of clear glass (the gate) comes down over it alone until a person approves. On approval the glass lifts, the culprit's ring turns pale mint, it steps out further and celebrates, and the rest are kept. The scene is a React Three Fiber canvas built from primitives, driven by the real investigation data.

The interface does not float panels all over the scene any more. On the investigation page there is one bar across the top and one dock, standing down the right side on a wide screen (centred under the scene below 901px), with three tabs: "What broke", "How we know", "The fix" (or "The rollback", or "Fixed"). The page brings forward the tab that matters now; the others wait. Everything deep (the full search table, repairs tested, the exact call, gate activity) lives in the Evidence drawer. The landing page opens on a short film of the same line-up, with one plain caption at a time, and then reads as a page: measured numbers, incident cards, how it works, and rollback against TrustGate.

Colour does jobs only. Amber means "needs you" and nothing else; cyan is the investigator and anything under the scan or being written; green is cleared or fixed; red is the culprit or a failure; grey is inconclusive or a plain fact. The cast wears cool neutrals. Text is Geist, anything a machine produced is Geist Mono, everything is sentence case, and nothing is smaller than 12px.

**Key Characteristics:**
- Near-black indigo room (scene `#0a1024`) with a faint perspective grid floor and two coloured rim lights; dark only.
- A neutral graphite cast on dark pads; state lives in pad rings, eye and antenna lights, the scan column and the glass gate, never in the robot's shell.
- One dock, one tab at a time, beside the scene; one top bar; one drawer for depth.
- Amber reserved for "needs you"; sky cyan for the scan; green and red for outcomes; grey for inconclusive.
- Geist Sans and Geist Mono, self-hosted; mono labels at 12px with no tracking; sentence case throughout.
- Strong ease-out, entrances once, hover only on hovering devices, everything at rest under reduced motion.

## Colors

A cold, near-black indigo field where light is spent only on state and on one person-sized decision.

### Primary
- **Ice White** (ink): the primary action colour as well as the text colour. Primary buttons ("Find it yourself", "Sign in") are solid ink with scene-coloured text; the active tab's number fills with ink.
- **Verified Green** (green, on Deep Forest on-green): cleared and fixed states, the approve button (the only green button), the result line once verified, insertion lines in the diff (ins-ink on ins-bg), passing tallies.

### Secondary
- **Needs-You Amber** (amber on amber-bg): the "Needs approval" status pill, the "needs you" mark on the tab that holds the ask, the dock's border while it asks (`rgba(251, 191, 36, 0.5)`), and the waiting countdown. Nothing else.
- **Scan Cyan** (sky on sky-bg): the investigator (its ear pods, pedestal ring and tag), the replay column, a gate being written, live lines, links, focus rings, the open pip in the search grid.
- **Culprit Red** (red on red-bg): the culprit's pad ring, tag and code chip, failing tallies, deletion lines (del-ink on del-bg), the alarm flash of the room on the landing film, the reject button.
- **Inconclusive Grey** (ink-2 on grey-bg): inconclusive results and tallies, wide-scope ("everyone") changes, demo and recorded-run chips, notices that are facts rather than asks.

### Tertiary (the scene)
- **Graphite** (graphite) shells with a near-black **Visor** (visor) and **Pad** (pad) bases; an undecided pad ring is **Rest Blue-grey** (pad-rest).
- **Cast neutrals** (cast-1 to cast-4, from `web/src/lib/cast.ts`, which cycles eight cool blue-greys): the trim each flag robot wears, and the agent's square mark in the bar. Only cool neutrals.
- **Gate Glass** (gate-glass): the capsule over the culprit; it tints toward cyan only while the change is written.
- **Fixed Ring** (fixed-ring): the pale mint ring of the one fixed flag, the brightest thing on the floor.
- **Rim lights**: cool cyan (rim-cool) from the left and warm orange (rim-warm) from the right; the orange is light, never a state.
- **Floor** (scene-floor) with grid lines `#27305a` and sections `#3b4680`, fogged into the scene colour.

### Neutral
- **Scene** (scene): page and canvas background, fog colour, text on primary buttons. **Scene 2** (scene-2) for raised regions.
- **Panel** (panel): the dock, top bar and cards over the scene, with `blur(18px) saturate(120%)`. **Panel Solid** (panel-solid): the drawer and the sticky tab strip.
- **Hairlines** (panel-line, panel-line-strong): every border; strong for buttons, chips and scene tags.
- **Ink 2** (ink-2) for secondary copy; **Ink 3** (ink-3, 6.4:1 on the panel) for meta, hints, inactive tabs and ruled-out flags.

### Named Rules
**The Amber Means You Rule.** Amber appears only where a person is being asked to act: the waiting status, the tab mark, the asking dock, the countdown. Inconclusive, demo data and wide scope are grey.

**The Cast Wears No State Rule.** Flag robots wear graphite with cool neutral trim. State is carried by the pad ring, eye and antenna light, the scan column and the glass, so a red robot never exists; a red ring under a grey robot does.

**The Same Job, Same Colour Rule.** A colour means the same thing on the stage, in the dock, in the grid, in the drawer and in the pills: a red ring, a red pip, a red tally and a red diff line all say "culprit or failed".

## Typography

**Display Font:** Geist Sans (with ui-sans-serif, system-ui)
**Body Font:** Geist Sans
**Label/Mono Font:** Geist Mono (with ui-monospace, SFMono-Regular, Menlo)

**Character:** A quiet engineering sans with tight negative tracking at large sizes, paired with a mono for every flag, value, id, time, count and call. Large type is weight 500, not bold.

### Hierarchy
- **Film line** (500, clamp 32px to 70px, 0.98): the landing film's one caption ("Five flags changed.", "Your call.").
- **Count** (Geist Mono 500, clamp 64px to 132px, 0.9): the landing film's big number of suspects left, with a 12px mono unit under it.
- **Display** (500, clamp 26px to 46px, 1.06): the landing page title; section heads ("Incidents", "How it works") and the measured numbers sit near this size.
- **Headline** (600, 27px in the wide dock): the one-sentence finding, with the culprit flag inline as a red mono chip.
- **Title** (600, 19px): section headings in the drawer, folds, the approval card and the how-it-works steps. The drawer title is 24px.
- **Body** (400, 15px, 1.55): base text; explanations cap at 68ch to 70ch.
- **Body small** (400, 13.5px to 14.5px): proofs, help text, the search mode line, notices.
- **Label** (Geist Mono 500, 12px, no tracking, sentence case): pills, chips, tags in the bar, tallies, table headers, counts. Scene tags are mono at 12.5px (13.5px, 600, for the investigator).

### Named Rules
**The Mono Is for Machines Rule.** Anything a system produced (flag key, value, id, time, count, call) is Geist Mono with tabular numerals; anything a person reads as a sentence is Geist Sans.

**The Twelve Pixel Floor Rule.** No text below 12px at any width; `code` is `max(12px, 0.86em)`.

**The Sentence Case Rule.** No uppercase labels and no tracked capitals; hierarchy comes from size, weight and ink level.

## Layout

The scene always fills the viewport. On the investigation page at 901px and wider, the dock stands at the right (16px from the edge, 90px from the top, 16px from the bottom, 520px wide) and the camera offsets its view by half the dock width so the row is centred in the space left of it; the top bar runs across at a 16px inset. Below 901px the dock is centred at the bottom (`min(720px, 100vw - 32px)`) and the camera frames the row in the upper half; on a tall phone screen the camera travels along the row with the investigator, and only tags with news stay.

The landing page is a 100vh film (bar floating over it at a 12px inset, title top-left at 34px, count top-right, caption and controls along the bottom at 28px), then content in a 1320px column with 32px gutters and about 72px between sections. Spacing runs in 4px steps, mostly 8, 12, 16, 24. Breakpoints: 640px (phone), 760px (film), 900/901px (dock and camera), 1040px (two-column sections), 1359px (dock and lattice squeeze); hover styles sit behind `(hover: hover) and (pointer: fine)`.

## Elevation & Depth

Depth is real in the scene (shadows from a key light, contact shadows, fog, a glass transmission material) and nearly flat in the interface. Panels are translucent frost over the scene with a hairline and one shared lift; the drawer is solid because it covers the scene.

### Shadow Vocabulary
- **Panel lift** (`box-shadow: 0 1px 0 rgba(255, 255, 255, 0.05) inset, 0 24px 60px rgba(0, 0, 0, 0.55)`): the dock, the bar and cards.
- **Drawer cast** (`box-shadow: -24px 0 60px rgba(0, 0, 0, 0.6)`): the Evidence drawer over a `rgba(0, 0, 0, 0.6)` scrim.
- **State glow** (`box-shadow: 0 0 8px` to `9px` of the state colour): open and culprit pips only. The culprit's face on incident cards is a 2px red ring with no bloom.
- **Alarm** (`box-shadow: inset 0 0 220px rgba(248, 113, 113, 0.55)`): the landing film's room flash when the agent breaks.
- **Beckon** (a ring of ink expanding to 16px and fading over 2.2s): the landing film's play button only.

### Named Rules
**The Light Is State Rule.** Things emit light only when they carry state: pad rings, eyes and antennas, the scan column, open and culprit pips. The orange rim light shapes the room; it never marks anything.

**The Frost Over, Solid Across Rule.** A panel beside or over the scene is frosted; a surface that covers the scene (the drawer, the sticky tab strip) is solid.

## Shapes

Small, firm radii for the tool and fully rounded pills only for tags that hang in the scene. Buttons and inputs 6px; status pills, code chips and the "needs you" mark 4px; tabs, result lines and the base panel radius 10px; cards 14px; the dock 16px; scene tags 999px; pips and dots are circles. Diff cards and tables are cut with hairlines, never with heavy frames, and no card sits inside a card (panels inside the dock lose their own frames). In the scene the gate is a capsule and the pads are short bevelled cylinders with a thin ring inset.

## Components

### Buttons
- **Shape:** gently squared (6px), 44px tall, 16px side padding, Geist 14px to 14.5px, weight 500.
- **Default:** faint fill `rgba(255, 255, 255, 0.06)`, strong hairline, ink text; hover lifts the fill to 0.12.
- **Primary:** solid ink with scene-coloured text; hover goes pure white and keeps the dark label.
- **Approve:** the one green button ("Approve and apply"), deep forest label; hover goes to ins-ink.
- **Reject:** red text and a 35% red hairline on transparent; red tint on hover.
- **Ghost:** 32px, no border, ink-3, for "Sign out" and "More".
- **Press and busy:** every button presses to `scale(0.97)` over 160ms; a busy label blurs 1.5px and fades while the request runs; disabled is 50% opacity.

### The dock and its tabs
- **Frame:** panel frost, hairline, 16px radius, panel lift; its border turns amber while it holds the ask.
- **Tabs:** three equal buttons in a strip with a hairline under it, 44px, 15px weight 500, ink-3 when idle. The active tab gets a faint fill and ink text; a numbered circle (mono 12px) fills with ink when on. The tab that holds the ask carries a small amber "needs you" mark. On a wide screen the strip is sticky and solid while the panel under it scrolls.
- **Inside:** "What broke" holds the one-sentence finding (culprit as a red chip, the fix line in green once fixed) and a compact timeline; "How we know" holds the search grid; "The fix" holds the approval card.

### Search grid and key
- **Header:** "The search" with a mono mode chip ("LLM-ranked search" or "Plain search"), a large count of suspects left (30px now, 20px for the steps: "5 → 2 → 1"), and one line saying what the mode means.
- **Key:** a short list, one entry per thing the grid shows: an open pip ("applied, still a suspect"), a red pip ("applied, the culprit"), a struck-through grey flag ("ruled out"), red and green mono tallies ("8/10 runs failed", "0/10 failed: passed"), and a grey "0/3 ?" for inconclusive.
- **Grid:** flag names as column heads in mono; one row per replay (Reproduce, Search, More runs, Confirm, Validate fix) with a pip where the flag was applied and a 3px dot where it was not; a mono tally at the right in green, red or grey. A ruled-out flag stays readable: struck through in ink-3, not faded. Rows arrive with a short rise while the recorded run replays; a pause button and scrubber sit under the grid.

### Approval card
- **Head:** "Approve this change" with an "Expires in" countdown.
- **Proof:** a short list of green-ticked facts above the change, then the term help.
- **Diff card:** flag and segment in mono, a scope chip (segment, or grey "everyone"), the environment, the rule, then deletion and insertion lines on their tints.
- **Ask:** the investigator's summary (marked "LLM-written", clamped to three lines with "More"), a pledge line, then the approver password and a primary "Sign in", then Approve and Reject.
- **After:** a green result line at 22px ("Fixed …") moves to the top of the tab, followed by "What the gate did": the exact call and a mono gate log.

### Evidence drawer
Solid panel-solid sheet from the right, `min(900px, 100vw)`, over a black 60% scrim; 340ms in and 260ms out on the drawer curve. A 24px title, then folded sections: each is a 19px heading, one line saying what is inside, and a chevron. Holds why this repair (with its confidence sentence), the explanation, the full search table (same pips, flag names angled over their columns, the culprit column as one red lane), repairs tested, the exact call, gate activity and the run budget.

### Status pills and chips
Mono 12px, 22px tall, 4px radius, 5px dot in the state colour on the state tint: amber "Needs approval", cyan "Searching", green "Verified", red "Failed". Demo-data and recorded-run chips are dashed, grey, and labels rather than warnings.

### The 3D line-up and the gate cell
- **Cast:** graphite robots from primitives (rounded body, glossy visor with two lit eyes, ear pods, belly plate, boots, antenna); trim is a cast neutral. Eye, belly and antenna light show mood: idle and search cyan-blue, alert amber, happy green, sad red. Robots follow the pointer with their heads.
- **Pads:** dark clearcoat discs with an emissive ring: blue-grey undecided, cyan under the scan, green cleared, red culprit, pale mint fixed.
- **Positions:** cleared flags step back, the culprit steps forward, the fixed flag steps furthest out; a pickable flag rises a little under the pointer.
- **Investigator:** a larger robot with cyan pods on a cyan-ringed pedestal behind the row; it moves to whoever it replays and comes to the front at rest. Its tag leads ("TrustGate · replaying").
- **Gate cell:** a clear glass capsule that drops over the culprit when a fix is proposed (tag "Gate · shut until you approve"), lifts and tints cyan while the change is written ("Gate · open for this one change"), and is gone once Flagsmith serves the fix.
- **Tags:** DOM pills projected onto 3D anchors, mono, dark fill, hairline, a dot in the state colour; the border takes the state (red fill for the culprit).

### Landing film
A 100vh line-up of the recorded run in ten beats (about 29s), one caption per beat, a big mono count of suspects left, a segmented progress bar with a pause button, and the source line ("Recorded run opspilot-eval-1, dramatised"). The visitor can play it themselves: "Find it yourself" breathes a ring, flags become clickable, and Approve appears in its own fixed slot at "Your call." The room flashes red when the agent breaks.

### Incident cards
Investigation rows on the landing page as 14px-radius cards: agent name with its square mark, a status pill, a row of small robot faces (grey shell, dark visor, lit eyes; red ring for the culprit, green for fixed), the finding as a sentence with the flag in mono, and "Open".

## Do's and Don'ts

### Do:
- **Do** keep amber for "needs you" only, cyan for the investigator and the scan, green for cleared or fixed, red for culprit or failed, grey for inconclusive and plain facts, in the scene and the interface alike.
- **Do** put state on pad rings, lights, the scan column and the glass, and keep robot shells graphite with cool neutral trim.
- **Do** show one tab of the dock at a time and send depth to the Evidence drawer.
- **Do** set flags, values, ids, times, counts and calls in Geist Mono with tabular numerals, at 12px or more.
- **Do** make the ink-white button the primary action and keep green for the approve button alone.
- **Do** use the strong ease-out (`cubic-bezier(0.23, 1, 0.32, 1)`) for entrances and presses and the drawer curve (`cubic-bezier(0.32, 0.72, 0, 1)`) for the drawer; play entrances once.
- **Do** give every scene state a still, readable pose under reduced motion.

### Don't:
- **Don't** use amber for demo data, inconclusive results or wide scope.
- **Don't** colour a robot's shell by state or give the cast warm or saturated trim.
- **Don't** add uppercase or tracked labels, or text under 12px.
- **Don't** add glow to anything that does not carry state; the culprit's face is a ring, not a bloom.
- **Don't** put a card inside a card, or give panels inside the dock their own frames.
- **Don't** add a second panel competing with the dock on the investigation page.
- **Don't** apply hover styles on touch devices, or load downloaded 3D models, textures or icon packages.

## Notes on the code as shipped

`web/src/app/globals.css` (about 5,400 lines) is not one clean layer. It reads top to bottom with later sections refining earlier ones: a base layer (the old frosted HUD), a near-black "instrument panel" skin, the landing page, a night-blue line-up theme, a "Reading" pass, the dock, the approve moment, two review passes and a final round. The values above are the ones that win in the rendered build, but many selectors are set two or three times (for example `button.primary` is green, then ink, then `.approve-btn` restores green; `.approve-head h2` is set to 17px, 15px and 19px; `.tag-gate` is amber, then neutral; `.eyebrow` starts as small mono capitals and ends as 12px sentence case). Some rules are dead (`.film-flag`, with 8.5px and 7.5px text, has no markup). Treat the custom properties in `:root` as the source of truth and consolidate before adding a new layer.
