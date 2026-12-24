# New-player onboarding

> **Updated 2026-12-24** for the original's rules and controls ([original-reference.md](original-reference.md)). The bottom of the screen is now one console: minimap, tabs 1 to 4, selection, and a 5 x 3 grid of orders whose letters sit where they do on the keyboard. Key 4 shows the upgrades in that same grid. The tutorial table below is current. The "In-match hints" table is the original plan; the hints in the game are the five tips in `src/ui/hud.ts`.

**[Spec]** "A new player should understand the game in one minute." New-player experience is also one of the project's two standing priorities. Tags are explained in [../DESIGN.md](../DESIGN.md).

## Principles

1. **Teach by doing, not by reading.** [Researched] Text tutorials fail because players skim them; let players press a button and see the result.
2. **Just in time.** [Researched] Introduce each mechanic when the player first needs it, one at a time.
3. **Play right away.** [Researched, Apple] Get the player into the match fast, with no splash screens or walls of options. Offer a skip, and keep a "How to play" reachable later.
4. **The world teaches.** [Judgment] The ring watermarks, the unit shape inside each bunker, and gold "+2" pops should explain most of the game before any hint is read.
5. **Never punish the first minute.** [Judgment] A new player should not lose a bunker before they know what a bunker is.

## The one-minute goal

Within 60 seconds of the match starting, a new player should have:

1. Selected their army.
2. Moved it.
3. Attack-moved it.
4. Seen a kill pay minerals.

And they should be able to answer: "What do I need to destroy to win?" and "Why are units from the middle stronger?"

## Start screen

**[Judgment]**

- One big **Play** button. Difficulty picker under it, defaulting to **Easy** on the first visit and remembering the last choice after that.
- One picture explaining the whole game in three lines, each with an icon:
  - "Your bunkers make soldiers for free."
  - "Kills pay minerals. Spend them on bunkers and upgrades."
  - "Destroy every enemy bunker to win."
- A small ring diagram: each ring tinted with its unit shape, center labeled "strongest", and the counter loop drawn as arrows between shapes.
- "Show hints" toggle, on by default.

## In-match hints

**[Judgment, structure from Researched sources]** Short, one line, anchored near the thing they talk about, with the key shown as a keycap. Each hint disappears as soon as the player does the action. Hints appear in order, but each waits for its trigger.

| # | Trigger | Hint | Done when |
| --- | --- | --- | --- |
| 1 | Match start, after 2 s | "Press **1** to select your army." | Army selected |
| 2 | After 1 | "**Right-click** to move." | A move order |
| 3 | After 2 | "Press **A** then click to attack-move. Units fight on the way." | An attack-move order |
| 4 | First kill by the player | "**+2**: kills pay minerals." (next to the minerals counter) | Shown for 4 s |
| 5 | Player walks near a crystal, or at 1:30 | "Walk over crystals for bonus minerals." | Crystal collected |
| 6 | Minerals reach bunker cost | "Press **3**, then build a bunker. Inner rings spawn stronger units." | Bunker placed |
| 7 | Supply reaches cap | "Supply full: bunkers paused. Build a depot or go fight." | Supply below cap |
| 8 | Minerals reach cheapest upgrade cost | "Press **4** for upgrades." | Upgrade bought |
| 9 | Two or more bunkers | "Press **2**, then right-click to set where new units go." | Rally set |
| 10 | Nuke becomes available | "Your builder can call a nuke. Everyone sees the warning." | Shown for 5 s |
| Any | Enemy nuke warning appears for the first time | "Nuke incoming! Move units out of the red circle." | Warning ends |

Rules for hints:

- At most one hint on screen at a time, except the nuke warning, which always shows.
- Hints never cover the minimap, the selection panel, or the center of the screen.
- After the player has done an action three times without a hint, never show that hint again (stored in local storage, wrapped in try/catch so it fails safely).
- An "x" closes the current hint, and a "Hide hints" option turns them all off.

## Interactive tutorial (built)

**[Judgment, built 2026-11-28]** Noah's view, from the original community: it shrank because new players had no tutorial and got kicked or flamed. The tutorial lets a new player learn every control alone, before anyone can judge them. It is offered from the start screen (highlighted as "New here?" until finished once, see D30) and can be replayed any time.

**Shape.** One guided match, about 3 to 5 minutes for a new player (a scripted bot finishes in about 1.5 minutes). The player keeps their normal corner, starts with 8 Troopers, and faces one scripted opponent whose bunker never spawns on its own. The other two players are removed. No AI runs; every enemy unit is placed by a step.

| # | Step | Advances when | Script |
| --- | --- | --- | --- |
| 1 | Press 1 to select your army | Army is selected (key or drag) | |
| 2 | Right-click the ground to move | A move order | Marker on a spot near the build zone, so that area gets explored |
| 3 | Press A, then left-click near the enemies | An attack order, or the squad is already dead | 5 enemy Troopers attack-move at the army |
| 4 | Win the fight. Every kill pays minerals | Squad dead | Mineral counter glows |
| 5 | Move your army onto the glowing crystal | Player collects a crystal | A blue crystal is placed nearby |
| 6 | Press 2, then right-click to set a rally point | A rally order (two-part checklist) | |
| 7 | Press 3 to select your Builder | Builder selected | |
| 8 | Press Z, then click inside the glowing square | A second bunker is placed or the Builder is walking to place it | Minerals topped up to the bunker price ("Training funds"); square marks a second-ring spot |
| 9 | Press 4 to see the upgrades | Upgrades showing | |
| 10 | Press W to upgrade weapons | An upgrade is bought | Minerals topped up; the W cell glows |
| 11 | Call your own nuke on the enemy squad | The squad is hit | 12 enemy Troopers stand far enough away that the blast misses the player's army. A miss gives another nuke. Nukes land at once, as in the original, so there is no warning to teach |
| 12 | Destroy the enemy bunker | Training bunker destroyed | Bunker drops to 6,000 health, so the last push is quick; 4 defenders appear |

Then a finish card recaps the controls and offers "Play a real match" (starts on Easy) or "Main menu".

**Rules the tutorial follows.**

- One short sentence of action, at most one of why. Keys show as keycaps and mouse buttons as a small mouse picture with the button lit, so the prompt reads without much text.
- Each step advances on the action itself. Actions done before a step starts do not count. If a precondition is missing (nothing selected), a yellow line under the prompt says what to press first.
- Every step can be skipped; "Exit" returns to the start screen.
- Never punish: the player's finished buildings cannot be damaged, and the training bunker cannot fall before the last step.
- A marker (ring, bobbing arrow, label) points at the thing in the world; when it is off screen an arrow sits at the screen edge. New players have not learned to scroll yet, so when a step's marker starts off screen the camera glides there once.
- The prompt sits at the top center. Notices and the mode bar move down while it runs. It never covers the minimap, selection panel, or command card.

**Code map.** `src/tutorial/steps.ts` (the step list), `director.ts` (step state machine, no DOM, runs in sim tests), `setup.ts` (world layout and scripted actions), `ui.ts` (prompt card, HUD glow, finish card), `draw.ts` (world markers), `tutorial.css` (every tutorial color and font, including the canvas marker colors through `--tut-*` variables; swap this file when the art style changes), `index.ts` (glue to Game through the `Scenario` hooks in `src/scenario.ts`). Positions and numbers are in `TUTORIAL` in `src/config.ts`.

**Testing.** `tests/tutorial.test.ts` covers setup, each kind of trigger, skipping, protection, nuke targeting, and a full scripted playthrough. `node tools/tutorial-e2e.cjs [url] [screenshotDir]` plays it in a headless browser with real key presses and clicks (the script moves the camera itself) and fails on console errors.

**Measuring.** Each run stores its per-step times and skips in local storage under `zc-tutorial-last`. No playtest with a real new player has happened yet, so the step order and wording are untested hypotheses. First things to watch: whether players read the prompt card at all, and whether step 3 (A then left-click) causes hesitation.

## Easy difficulty as an onboarding tool

**[Judgment, see D9 and ai.md]**

- AIs do not attack the human for the first 3 minutes.
- AIs fight each other at least as much as they fight the human.
- AIs keep their first nuke until 15:00, unless they are about to lose a bunker.
- AIs retreat early and do not chase far, so the player gets to feel winning fights.

## Feedback that teaches

**[Judgment]**

- Hovering a ring shows "This ring spawns: [shape] Brute" with its one-line role.
- Placing a bunker shows a ghost preview with the unit shape it will spawn, and turns red where placement is not allowed, with the reason.
- When a counter hit lands, show the counter spark. On a player's first counter win, a one-time tip: "Brutes beat Raiders."
- Defeat screen explains what happened in one sentence ("Orange took your last bunker at 12:40") and gives one tip based on stats (for example, "You never built a second bunker. Try one around minute 3.").

## Measuring it

**[Researched: measure tutorial completion and early drop-off]** **[Judgment: how]**

- Add a dev-only overlay (behind a URL flag like `?debug=1`) that records, per session in local storage: time to each hint's "done" action, whether the first match was finished, and the match result.
- Playtest checklist for any change to the first minute: watch a person who has never seen the game, say nothing, and note where they hesitate for more than 5 seconds. Write findings into this doc.
- Targets: all of steps 1 to 3 done within 45 seconds; first extra bunker before 5:00 on Easy; a new player finishes their first Easy match (win or lose) rather than quitting.
