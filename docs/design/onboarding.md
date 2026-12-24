# New-player onboarding

> **Updated 2026-12-24** for the original's rules and controls ([original-reference.md](original-reference.md)), and again the same day after three playtests by fresh helpers (see [What the first playtests found](#what-the-first-playtests-found)). This page now describes what is in the game. The rules, hotkeys and console layout stay the original's; everything here is help on top, and one switch ("Show tips") turns the in-match part off.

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

Built in `src/ui/hud.ts` (`showStart`).

- Three cards with an icon each: your bunker makes soldiers for free, kills pay minerals, destroy every enemy bunker to win.
- One strip from the edge of the map to the center: Troopers, Raiders, Brutes, Snipers, with the same symbols as on the floor tiles.
- **Only one big button.** For someone who has not finished the tutorial it is "Start tutorial"; starting a match is there as "Skip it and start a match". After the tutorial the big button starts a match. (Whether to force the tutorial is still D30.)
- Easy is selected on the first visit. After that the last choice is remembered.
- "Show tips" is on by default. The same switch is in the settings, and every tip carries a "Turn off tips" link.

## In-match help

**Tips** (`src/ui/tips.ts`, numbers in `TIPS` in `src/config.ts`). One at a time, just above the console. Each waits for its moment and closes when the player does what it says. A tip that was learned never returns, also not in later matches. The highlighted part of the screen is the one it talks about. The list is in order of priority:

| Tip | Appears when | Closes when |
| --- | --- | --- |
| What happened (`loss`) | A fight was clearly lost; see below | After 14 s |
| Under attack | The player's base is hit | The player attacks |
| Shooting only the bunker (`focus`) | The army was ordered onto a bunker itself | After 14 s |
| Select the army, then attack | Match start (not after the tutorial) | Done |
| Upgrade | Enough minerals for the first level | An upgrade is bought |
| Where the enemies are (`goal`) | 0:06; their corners flash on the minimap | After 14 s |
| Your one nuke | A big enemy crowd is in sight, away from the player's own army | A nuke lands |
| Army full | Supply is at the cap | Soldiers fall again |
| Your partner | Team mode, 0:25 | After 14 s |
| Crystal | One is in sight; it flashes on the minimap | One is collected |
| New soldiers are not in your group (`again`) | 12 or more were left out of the selection | The army is selected again |
| Rally | 1:40 (not after the tutorial) | A rally point is set |
| Second bunker / save up for one / elite | Affordable / after five upgrade levels / two bunkers and enough minerals | Done |

**Why did I lose those soldiers?** (`FightWatch` in `src/ui/coach.ts`, numbers in `COACH`.) After a fight that went badly, one sentence names the most likely reason: a nuke, your own nuke, walking instead of attacking, outnumbered (with both counts), fighting beside an enemy bunker, a stronger soldier type, missing upgrades, or two teams at once. It uses only enemies the player could see, so it never leaks what the fog hides. It is a rule of thumb, not an analysis: it can pick the second most important reason.

**Goal line** (`#goal`, top center): how many enemy bunkers are left, with a square in each living enemy's color.

**Rest the mouse on something** (`src/ui/hover.ts`): floor symbols say which soldiers a bunker there makes; enemy soldiers, buildings, crystals, the watchtower and the corner bay each explain themselves in a sentence. While placing, a warning appears for a bunker close to enemies and for a nuke that would hit your own side.

**End screen:** who took your last bunker and when, then one tip for next time that fits what happened in the match (`matchLesson`).

Rules for tips:

- At most one on screen. An urgent one takes the place of a calmer one, which can come back.
- Never over the minimap, the selection panel, the command grid or the center of the screen.
- Name keys with the tokens from `src/settings/keys.ts`, so they follow the player's own hotkeys.

## Interactive tutorial (built)

**[Judgment, built 2026-11-28]** Noah's view, from the original community: it shrank because new players had no tutorial and got kicked or flamed. The tutorial lets a new player learn every control alone, before anyone can judge them. It is offered from the start screen (highlighted as "New here?" until finished once, see D30) and can be replayed any time.

**Shape.** One guided match, about 3 to 5 minutes for a new player (a scripted bot finishes in about 1.5 minutes). The player keeps their normal corner, starts with 8 Troopers, and faces one scripted opponent whose bunker never spawns on its own. The other two players are removed. No AI runs; every enemy unit is placed by a step.

| # | Step | Advances when | Script |
| --- | --- | --- | --- |
| 1 | Press 1 to select your army | Army is selected (key or drag) | |
| 2 | Right-click the ground to move | A move order | Marker on a spot near the build zone, so that area gets explored |
| 3 | Press A, then left-click near the enemies | An attack order, or the squad is already dead | 5 enemy Troopers attack-move at the army |
| 4 | Win the fight. Every kill pays minerals | Squad dead | Mineral counter glows |
| 5 | Walk your army over the glowing crystal | Player collects a crystal | A blue crystal is placed nearby and shown through the fog |
| 6 | Press 2, then right-click to set a rally point | A rally order (two-part checklist) | |
| 7 | Press 3 to select your Builder | Builder selected | |
| 8 | Press Z, then click inside the glowing square | A second bunker is placed or the Builder is walking to place it | Minerals topped up to the bunker price; square marks a second-ring spot, and the step names the price and the floor symbol |
| 9 | Press 4 to see the upgrades | Upgrades showing | |
| 10 | Press W to upgrade weapons | An upgrade is bought | Minerals topped up; the W cell glows |
| 11 | Call your own nuke on the enemy squad | The squad is hit | 12 enemy Troopers stand far enough away that the blast misses the player's army. A miss gives another nuke. Nukes land at once, as in the original, so there is no warning to teach |
| 12 | Attack the ground beside the enemy bunker, so soldiers are fought first | Training bunker destroyed | Bunker drops to 6,000 health, so the last push is quick; 4 defenders appear |

Then a finish card recaps the controls and offers "Play a real match" (starts on Easy) or "Main menu".

**Rules the tutorial follows.**

- One short sentence of action, at most one of why. Keys show as keycaps and mouse buttons as a small mouse picture with the button lit, so the prompt reads without much text.
- Each step advances on the action itself. Actions done before a step starts do not count. If a precondition is missing (nothing selected), a yellow line under the prompt says what to press first.
- Every step can be skipped; "Exit" returns to the start screen.
- Never punish: the player's finished buildings cannot be damaged, and the training bunker cannot fall before the last step.
- A marker (ring, bobbing arrow, label) points at the thing in the world; when it is off screen an arrow sits at the screen edge. New players have not learned to scroll yet, so when a step's marker starts off screen the camera glides there once. It zooms out when it has to, so the army and the target are both in view.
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

## What the first playtests found

2026-12-24, on the version before this page's changes. Three AI helpers with no knowledge of the game played it from the start screen through a browser, seeing only screenshots. They are **not real people**: they read every word and never get bored, so treat this as a list of unclear things, not as proof that something works.

| Where they got lost | What was done |
| --- | --- |
| Soldiers in the back rows stand still while the front dies | A game behavior, handed to the gameplay thread. The `loss` tip explains the rest |
| The partner does nothing for minutes on Easy | Same |
| Clicking a bunker makes the army ignore the soldiers shooting at it | `focus` tip, tutorial's last step |
| A 1000 mineral bunker built beside enemies was lost | Warning while placing |
| New soldiers are not in the selected group | `again` tip |
| Tips stopped at 0:42 | Tips now follow the match |
| "50/50" was not understood | `full` tip |
| No idea where the enemies are, or how many are left | `goal` tip, goal line |
| The Builder died without a word, the watchtower and floor symbols were a mystery | Notices, hover cards |
| "Capacity" and two different "Shield" buttons | Now "Gunners" and "Trooper HP" |

What they liked best was the nuke. What taught best was the label that appears while placing a bunker.

**A beginner's odds** (`npx tsx tools/beginner.ts`, a scripted player who only does what the tips say, against Easy). Free for all: 3 wins of 3, after 6 to 9 game minutes. Teams: no win by 50 minutes (one game), and players who never upgrade lost after 25 to 38. Very few games, but a first team match looks much longer and harder than a first free for all. Measured before the idle soldier and partner changes, so repeat it after them.

## Measuring it

**[Researched: measure tutorial completion and early drop-off]** **[Judgment: how]**

- Add a dev-only overlay (behind a URL flag like `?debug=1`) that records, per session in local storage: time to each hint's "done" action, whether the first match was finished, and the match result.
- Playtest checklist for any change to the first minute: watch a person who has never seen the game, say nothing, and note where they hesitate for more than 5 seconds. Write findings into this doc.
- Targets: all of steps 1 to 3 done within 45 seconds; first extra bunker before 5:00 on Easy; a new player finishes their first Easy match (win or lose) rather than quitting.
