---
version: 1
slug: "web-src-app"
primary_target: "web/src/app"
related_targets: ["web/src/components"]
---

# TrustGate web app (landing film and investigation line-up)

Mode: Operate. Audience: hackathon judges watching the demo video; the working user it portrays is
an engineer approving one exact Flagsmith change. Task: see what broke, how TrustGate knows, what
will change, then approve or reject. Constraints: Next.js 16, React 19, plain CSS, React Three
Fiber scene with procedural characters (no downloaded assets), self-hosted fonts, mock and real
data, recorded on video.

## Direction contract

THESIS: The investigation as a line-up: every changed flag is a character in a row, the
investigator replays them one by one, the culprit is singled out and contained under a glass gate,
and a person opens the gate for that one change. It refuses the dashboard of tiles and tables; the
evidence is one dock beside the scene and a drawer behind it.

OWN-WORLD: A near-black indigo room (#0a1024) with a faint perspective grid floor, lit cyan from the
left and warm orange from the right. A neutral graphite cast with cool blue-grey trim on dark pads;
state lives only in pad rings, eye and antenna lights, a cyan scan column and a clear glass capsule.
Interface: one frosted top bar, one frosted dock with three tabs, a solid Evidence drawer. Geist and
Geist Mono, sentence case, 12px floor. Amber means "needs you" and nothing else; cyan is the
investigator and the scan; green cleared or fixed; red culprit or failed; grey inconclusive.

STORY: The landing film plays the recorded run in ten captioned beats: five flags changed, the agent
broke (the room flashes red), the investigator replays, three step back, one more replay, found it,
the glass gate drops over the culprit alone, "Your call.", the gate opens, fixed and the rest stay.
The visitor can play it themselves. On an investigation the same line-up replays the real search
while the dock moves from "What broke" to "How we know" (the search grid fills row by row) to "The
fix" (marked "needs you"), where the approver reads the proof and the exact diff, signs in and
approves; the gate lifts, the culprit's ring turns mint, it steps out and celebrates; Verified.

FIRST VIEWPORT: Landing: full-viewport film; floating bar (brand, "Nothing changes in Flagsmith
until a person approves", demo chip); title top-left; big mono count of suspects top-right; the
line-up across the middle with the investigator behind it; caption, progress segments and pause at
the bottom left; "Find it yourself" (ink primary) and "Open a real one" bottom right.
Investigation: full-viewport scene; top bar (Inbox, agent mark and name, status pill, demo or
recorded chip, replay chip with Skip, Evidence); the row centred left of the dock; the dock down
the right (520px) with its three tabs; a keyboard hint bottom-left.

FORM: The shipped line-up replaced the earlier "3D sandbox arena" (twilight studio, white plastic
robots, sandbox pods, a Gatekeeper and doors, a token flying to Prod) in PR #38. The user's standing
asks still hold: "Clean product, no metaphor" in the interface, "I don't want this to look like
another dashboard", and an immersive, character-led scene. This contract records the line-up as
built on main (b10e760); DESIGN.md is its system.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, DESIGN.md, and every shipping raster carrying its provenance

## Signature interaction

The glass gate: when a fix is proposed a clear capsule drops over the culprit alone ("Gate · shut
until you approve") and the dock's border and the fix tab turn amber. Approval lifts the capsule
and tints it cyan while the change is written ("Gate · open for this one change"), then it is gone;
the culprit's pad ring turns pale mint, it steps furthest forward and celebrates, and the rest are
kept. Drag to look around; robots follow the pointer with their heads; Space replays the search,
arrow keys step it, E opens Evidence; on the landing film the flags are clickable when the visitor
plays it.

## Motion grammar

Strong ease-out (cubic-bezier(0.23, 1, 0.32, 1)) for every entrance and press; buttons press to
0.97 over 160ms; dock panels rise into focus as the replay reaches them (320ms to 420ms); film
captions rise from a 10px blur (520ms) and the count drops in; the scene moves by per-frame easing
(suspects step back and forward, the gate drops and lifts, the investigator travels, the camera
reframes); the drawer runs on the drawer curve (340ms in, 260ms out); work in progress is a sweep
of three dots, not a pulse; hover only on hovering devices; under reduced motion every element and
every scene state holds a still, legible pose.

## Unresolved

globals.css carries stacked skin layers; consolidation is owed before new surfaces are added.
