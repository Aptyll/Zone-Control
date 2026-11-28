# New-player onboarding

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

## Easy difficulty as an onboarding tool

**[Judgment, see D9 and ai.md]**

- AIs do not attack the human for the first 90 seconds.
- AIs fight each other at least as much as they fight the human.
- AIs do not nuke the human before 6:00.
- AIs retreat early and do not chase far, so the player gets to feel winning fights.

## Feedback that teaches

**[Judgment]**

- Hovering a ring shows "This ring spawns: [shape] Warden" with its one-line role.
- Placing a bunker shows a ghost preview with the unit shape it will spawn, and turns red where placement is not allowed, with the reason.
- When a counter hit lands, show the counter spark. On a player's first counter win, a one-time tip: "Wardens beat Strikers."
- Defeat screen explains what happened in one sentence ("Orange took your last bunker at 12:40") and gives one tip based on stats (for example, "You never built a second bunker. Try one around minute 3.").

## Measuring it

**[Researched: measure tutorial completion and early drop-off]** **[Judgment: how]**

- Add a dev-only overlay (behind a URL flag like `?debug=1`) that records, per session in local storage: time to each hint's "done" action, whether the first match was finished, and the match result.
- Playtest checklist for any change to the first minute: watch a person who has never seen the game, say nothing, and note where they hesitate for more than 5 seconds. Write findings into this doc.
- Targets: all of steps 1 to 3 done within 45 seconds; first extra bunker before 5:00 on Easy; a new player finishes their first Easy match (win or lose) rather than quitting.
