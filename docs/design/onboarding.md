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

## Main menu

Built in `src/menu/` ([menus.md](menus.md)).

- **Only one big button.** On a first visit it is "Start tutorial", alone with a sentence about it and a quiet "Skip it and choose a match". Afterwards it is "Play". Until the tutorial is done once, a line under Play still offers it. (Whether to force the tutorial is still D30.)
- The two modes are drawn as small boards with every player's place on them, so who fights whom is clear before reading.
- Easy is selected on the first visit. After that the last choice is remembered.
- "How to play" is always in the top bar: the tutorial, three pictures of the idea (your bunker makes soldiers for free, kills pay minerals, destroy every enemy bunker to win), the strip from the edge of the map to the center with the floor symbols, and every control on a picture of the player's own keyboard and mouse.
- "Show tips during a match" is on by default. The switch is there and in the settings, and every tip carries a "Turn off tips" link.

## In-match help

**Tips** (`src/ui/tips.ts`, numbers in `TIPS` in `src/config.ts`). One at a time, right on top of the tabs and as wide as they are. Each waits for its moment, and for the news at the top of the screen to be over, and closes when the player does what it says. A tip that was learned never returns, also not in later matches. **One that nobody follows goes as soon as it was read** (`TIPS.rest`), which is after 10 to 15 seconds. It waits for somebody who has pressed one of its keys, and the first steps wait for everybody (`basic`). It may come a second time in the match, two minutes later or more (`TIPS.again`), because the first time may have been in the middle of a fight. After three matches (`TIPS.reads`) it is known too, because some players do things their own way. **After a tip that was only read there is none for 40 seconds** (`TIPS.pause`), after one that was followed the next step comes at once, and a warning always does. So the list below is told over several matches, the most important things first. The explanations of lost fights are counted by their reason. One that stops being true before it could be read may try once more (`TIPS.tries`). **[Measured]** 2026-12-25, a computer player with the tips of a person who finds the first steps and then ignores every tip, 12 minutes per match on Normal: one is on the screen for 38%, 34%, 32%, 22% and 8% of their first five matches. When tips stayed for 20 to 45 seconds and followed each other after 2.5, it was 62%, 50%, 37%, 16% and 5%, and a fresh look at pictures from real matches found one in six of eight. The key to press next is lit, among its words and on the screen, and what it talks about without a key (the supply, the partner) breathes three times. The list is in order of priority:

| Tip | Appears when | Closes when |
| --- | --- | --- |
| What happened (`loss`) | A fight was clearly lost; see below | After 14 s, or as soon as there is what it says to wait for, or the player does what it says |
| What that said to wait for is there (`now`) | Within two game minutes after such a report: the army is full and stands around, or there are enough minerals | The player attacks, or the minerals are spent |
| Under attack | The player's base is hit | The player attacks |
| Shooting only the bunker (`focus`) | The army was ordered onto a bunker itself | The player attacks something else |
| Select the army, then attack | Match start (not after the tutorial) | Done |
| Upgrade | Enough minerals for the first level | An upgrade is bought |
| Where the enemies are (`goal`) | 0:06; their corners flash on the minimap | After 14 s |
| Wait for a bigger army (`gather`) | In the first 80 game seconds, with less than 60% of a full army | It is full |
| Go and get the nearest enemy bunker (`first`) | Only on Easy: full army in the first 8 game minutes, not at an enemy bunker yet | A bunker fell |
| Fight around the middle first (`plan`) | Not on Easy: from 70 game seconds, with one bunker | After 16 s |
| Your one nuke | A big enemy crowd is in sight, away from the player's own army | A nuke lands |
| Army full (`full`) | Supply is at the cap, and most of the soldiers stand around. It says that no new ones come until then | The player attacks |
| An enemy bunker was repaired (`mended`) | The player's army had shot at it, and they see it again with a quarter more of its health (`TIPS.mended`). It flashes on the minimap | After 14 s |
| An enemy builds a bunker (`site`) | The player sees it, it is less than half finished, and the army is big enough. It flashes on the minimap | The player attacks |
| Your partner | Team mode, 0:25 | After 14 s |
| Call your partner (`signal`) | The team has seen an enemy bunker and the army is big enough | A signal is given |
| Crystal | One is in sight; it flashes on the minimap | One is collected |
| New soldiers are not in your group (`again`) | 12 or more were left out of the selection | The army is selected again |
| Rally | 1:40 (not after the tutorial) | A rally point is set |
| Soldiers inside the bunker (`inside`) | An attack on the player's base is over, soldiers stand at a bunker, and nobody is in it | Soldiers were sent in |
| Repair your bunker (`repair`) | One of the player's has less than 70% of its health, nobody shoots at it, and the Builder is idle. It says how to have it done always | Something is repaired |
| Second bunker / save up for one / elite | Affordable / as soon as there are 400 minerals (`saveFrom`), or after three upgrade levels / two bunkers and enough minerals | Done |
| Lead only some soldiers (`some`) | 2:30, once the player has attacked and has a big enough army | A frame was dragged around soldiers |
| Keep upgrading (`levels`) | Two bunkers or more, fewer than 10 upgrade levels for each of them, and enough minerals | It has that many |
| Supply Cache (`cache`) | The army is full, there are two bunkers and enough minerals, but no Supply Cache | One is started |
| First Howitzer (`howitzer`) | An elite bunker, enough minerals, and no Howitzer | One is started |
| Moving the Howitzer (`gun`) | The first one is finished | It is packed up or deployed |
| Another nuke (`buynuke`) | The first one is used, and there are enough minerals | It is bought |
| Esc opens the menu | 0:40, when nothing else needs saying | The menu was opened |

**Why did I lose those soldiers?** (`FightWatch` in `src/ui/coach.ts`, numbers in `COACH`.) After a fight that went badly, **a heading says what to do next**, and one line under it what happened. It was the other way around until 2026-12-25: "You lost 25 soldiers at home" stood there in bold and "press 3, B" in thin letters, but in a fight most people read only the bold ones, and the past is no help. The two lines have about 50 and 60 letters, and a test checks every one of them.

**It never asks for what the player cannot do right now.** Keys are only named for what there are minerals for (`affords`, `buy`). Otherwise it says how much to save: "Save 225 minerals for a Turret". A critic had seen "press 3, B" above a purse with 80 minerals.

**In a battle only what helps there comes up.** While at least ten of the player's soldiers fight others (`TIPS.battle`), nobody has eyes for "Make a bunker elite". So then only these come: the base is attacked, they shoot only the bunker, a crowd worth a nuke, the first steps, and reports on a lost fight that help right away, like soldiers that walk without shooting (`RIGHT_NOW` in coach.ts). The rest waits for the end of the battle, a report for 20 seconds at most. A calm one that is up when a battle begins goes as soon as it was read. **[Measured]** two matches of computer players, eleven minutes each, a third of that battles: 7 of 34 tips began in the middle of one, now 4 of 35, and those were the nuke three times and soldiers that walked. A fresh critic had seen tips about bunkers and elites across a fight.

**Four have their moment** (`timely`): keep the minerals for a second bunker, build it, an enemy's building site, and an enemy bunker that was repaired. They go before the other calm tips and do not wait for the 40 seconds of quiet after the last one. Most players get the first big money at once, 500 from the first enemy bunker that falls, and somebody who does not know what else it is good for spends it within seconds. The League player of the [sixth round](#what-the-first-playtests-found) had 570 minerals at 2:37 and bought small upgrades. "Save 1000 minerals for a second bunker" came at 3:52, and they noted that they would have saved if they had read it with the 570. **[Measured]** 2026-12-27, two matches of the scripted beginner on Easy (seeds 21 and 22) with the tips beside it: the tip now comes in the same second as the money. Before, it came 27 seconds later in one match and never in the other. The advice costs nothing: with one level of four upgrades and then the bunker, the script had its second bunker at 5.8 game minutes instead of 8.1 with four levels of each, and won after 21.0 instead of 21.3 (8 matches each).

**The line explains the heading**, so it says why that helps: "Build your next bunker closer to the middle. Tiles there make Brutes: 10 match 13 Troopers." Until 2026-12-27 it said "10 of Crimson's Brutes match 14 Troopers", and nobody could see what that had to do with the middle.

**What has to be waited for is counted beside the words, and the tip comes back when it is there.** "Go again with 50 soldiers" has 31/50 at its right end, with the same sign and numbers as at the top right of the screen (`needs`). That tip is long gone when the army is back: in nine computer matches that took between 32 and 151 seconds, unless the next fight came first **[Measured]**. So a second one comes then, `now`, and says what to press: "Attack with all 50 soldiers: 1 A. Then click an enemy bunker on the minimap", and those bunkers flash. After "Save 225 minerals for a Turret" it says "Build a Turret: 3 B". It does not come to somebody whose army is already on its way, who closed the first one, or later than two game minutes after it. Until 2026-12-27 the advice stopped one step before the key, and "Save 225 minerals" still stood there with 230.

After an enemy's nuke the heading is "Rose has no nuke left now", and below it "Everyone starts with one. It waits for a crowd that stands still." It said "Keep your army moving" until 2026-12-27, and both players of the sixth round felt tricked: everything else tells them to stand at a bunker with everybody they have. That the danger from this enemy is over is new to them, and it is no secret, because nobody can hold two. The tutorial's nuke lesson says that everyone starts with one, too.

First come the causes anybody would point at: a nuke, your own nuke, a Howitzer or a turret that did at least half of the killing, soldiers that walked, soldiers that shot only a building. Otherwise it counts, from the shots, the two things that decide a fight ([balance-testing.md](balance-testing.md#what-decides-a-real-fight)): how many soldiers of each side were shooting at the same time, and how good each of them was. It names the bigger one.

**Both numbers of a report are about the same two sides.** Where a partner fought along, its soldiers are in the losses as well as in the kills: "You and Aqua lost 65, Crimson lost 71". The enemies have a name when one player did at least three quarters of their shooting. Otherwise it is "they". An army that is gone although the fight went well hears so: "A close fight", or "You won this fight" from 1.4 kills for each loss (`goodTrade`). That is no trouble, so its picture is one of the player's own soldiers and not red. It sounds like the end of a fight, so it waits for that: until nobody has shot for three seconds, or for 80 seconds, twice as long as a report on a fight that goes badly. Until 2026-12-27 "A close fight" could come while the enemies still ran, which a first-time player (played by Claude) found wrong. Until 2026-12-25 it said "You lost 38 soldiers, they lost 71. An even fight", because the partner's losses were missing. The line also gave how many were shooting on average, "About 7 against 2", and somebody who read it for the first time asked who the 7 were and how 2 can lose 12. Now it says the same in words.

| When | The heading: what to do next | The line: why |
| --- | --- | --- |
| More of them than of the player's side were shooting at the same time | "Wait until you have 50 soldiers, then attack". With a full army "Call Aqua to help", or "Attack where fewer enemies stand" | "You lost 20 soldiers, Crimson lost 6" |
| A second team did at least a quarter of the shooting | "Let the two teams fight each other first" | "You lost 38 soldiers between them" |
| Next to a bunker of the player's side | "Build a Turret", with its keys, or how much to save for it | "You lost 25 at home. A Turret fights like 12" |
| At most 40% of the player's soldiers were ever there together | "Gather your whole army first, then attack" | "Only 8 of your 24 soldiers fought at the same time" |
| Next to an enemy bunker | "Come back with 50 soldiers", or "Strike while they fight somebody else" | "You lost 30 soldiers at Crimson's bunker" |
| Better soldiers | "Build your next bunker closer to the middle", because every ring makes better soldiers than the one around it (it said "on a Brute tile" before, and nobody knows what that is). Or an elite bunker, or more damage, whichever makes the most difference | What that difference alone is worth: "Tiles there make Brutes: 10 match 13 Troopers", "10 elite Troopers match 13 normal ones", "Theirs are upgraded: 10 match 14 of yours" |

It uses only what the player's side could see, so it never leaks what the fog hides. The picture beside the words shows who did it, in their color, so a new player knows whose army that was before reading anything. When nobody saw them, it is one of the player's own soldiers. It says nothing when neither cause is clear, and names each cause at most twice in a match (`sayTimes`) and in three explanations altogether. After one there is none for 75 seconds (`quietSeconds`), which is about the time an army takes to come back. **[Measured]** 2026-12-25, 12 matches of the scripted beginner (`tools/beginner.ts` plays the same way): checked against all shots around the place, it names the bigger cause in 78 of 90 sentences. The rule of thumb before it, which counted soldiers standing near the first one to die, did in 60 of 150, and gave the same advice up to nine times in a match. Its numbers were set again for [the front row](movement.md#the-front-row): in two matches of computer players it names a cause for 85% of the badly lost fights, and it is the bigger one in 78% of them (75% and 69% before). Whether the advice helps people is not tested yet.

**The goal** is said where a new player learns the game, not in the HUD: in the first step of the tutorial, on the "How to play" page, over the arena when one of the first three matches opens ([menus.md](menus.md#the-opening-of-a-match)), and in one tip in the opening seconds that flashes the enemies' bunkers on the minimap. Those are on the map from the start (Noah, 2026-12-26), so a new player always sees whom to attack and where. The line at the top of the screen that repeated it all match long is gone (Noah, 2026-12-25: "redundant for good players").

**Whose bunker is whose** is said when the camera has come down in one of the first three matches: "Your bunker" and "Aqua's bunker" stand above the two for five seconds ([menus.md](menus.md#the-opening-of-a-match)).

**Rest the mouse on something** (`src/ui/hover.ts`): floor symbols say which soldiers a bunker there makes, and the card is called after them ("Raider tile"); buildings (except the one that is selected, about which the console talks), crystals, the watchtower and the corner bay each explain themselves in a sentence. Enemy soldiers say how strong they are in soldiers the player knows: "10 of them fight like 13 of your Troopers". A click shows all their numbers. An explanation comes three times (`TIPS.reads`), then it is known, and never while an enemy is in view or the player's own soldiers shoot there, because nobody reads during a fight. How strong an enemy is never stops, but in a fight each kind says it once in two minutes. A card comes to a mouse that went there and rests, not to one that has just given an order, and goes as soon as the view or the soldier moves on. While placing, a warning appears for a bunker close to enemies and for a nuke that would hit your own side.

**Results after a defeat:** who took your last bunker and when, then one tip for next time that fits what happened in the match (`matchLesson`).

**Results after a win** (since 2026-12-27) name one thing to try next, with its picture: soldier upgrades, a second bunker, the nuke, an elite bunker, a Howitzer, in this order (`nextThing` in `src/ui/coach.ts`). Easy can be won without ever seeing the last two: a test player (played by Claude) won and did not know what they are for. The tip in a match about elite bunkers waits until there are 1500 minerals, and that player had always spent them on upgrades before. A tip that tells a beginner to save so much might cost them the match, and after it there is time to read. What somebody did in any match, won or lost, is never named, each thing is named after three wins at most (`TIPS.reads`), and nothing with the tips turned off. Then the chart of the armies has its place back.

Rules for tips:

- At most one on screen. An urgent one takes the place of a calmer one, which can come back. So does bad news: when a nuke hits, advice about upgrades makes way until it has been told.
- A picture of what it is about stands in front (`about`), so that a tip can be guessed before it is read. An enemy's bunker has an enemy's color.
- Say what to press and what it brings, and nothing else. Best is one line, about 60 letters. Two lines are the most, which is 105 letters, or a heading with 60 under it, and tests check it. Until 2026-12-25 many tips had three or four, and nobody reads that in a fight.
- Name the keys in the order they are pressed, side by side and without commas: `{army} {attack}`. The mouse is one of them: `{LMB} click`, `{RMB} right-click`. The one to press next lights up, in the tip and on the screen ([hud.md](../visuals/hud.md#slabs)).
- What there has to be enough of first goes into `needs` and is counted beside the words. Those have less room then, about 48 letters in a line.
- A tip that is no longer true goes away (`still`): "You have minerals to spend" once they are spent.
- Never over the minimap, the selection panel, the command grid or the center of the screen.
- Name keys with the tokens from `src/settings/keys.ts`, so they follow the player's own hotkeys.

## Interactive tutorial (built)

**[Judgment, built 2026-11-28]** Noah's view, from the original community: it shrank because new players had no tutorial and got kicked or flamed. The tutorial lets a new player learn every control alone, before anyone can judge them. It is offered from the start screen (highlighted as "New here?" until finished once, see D30) and can be replayed any time.

**Rebuilt 2026-12-24** in three short chapters on the real 2v2v2v2 layout. The first version was a list of key presses: it never showed the goal at the start, only mentioned the camera on the last card, and had no partner.

**Shape.** One guided match, about 3 minutes (a script finishes in just over one). The player keeps their normal corner and starts with 8 Troopers. The partner's bunker stands next door and stays quiet until the player calls for help. One training opponent (Crimson) has a bunker that never makes soldiers on its own; everybody else is removed. No AI runs; every enemy and partner soldier is placed by a step.

| Chapter | Step | Advances when | Script |
| --- | --- | --- | --- |
| Fight | The goal: "This is an enemy bunker. Destroy every enemy bunker and you win." | "Got it", or 10 s | The camera shows the bunker first, large and alone, then glides home |
| | "These are your soldiers." Press 1 to select them all | Army is selected (key or drag) | |
| | Right-click to move | A move order | |
| | Press A, then left-click near the enemies | An attack order | 5 enemy Troopers walk out of the dark and stop where the army can just see them, too far away to shoot. They come closer once the order is given, so there is time to read. If the army walks into them and wins before that, another squad comes |
| | Win the fight; kills pay minerals | Squad dead | |
| Grow | Look around for a crystal: screen edge, arrow keys or minimap | The player moved the camera and the crystal is in view | The only step where the camera does not help |
| | Walk the army over it | Crystal collected | |
| | Spend: press 4, then W | An upgrade is bought | |
| | Second bunker: 3, Z, click the green square | Placed, or the Builder is walking there | A row shows Troopers to Snipers, edge to center. Minerals are kept at the bunker price, so nobody can spend them and get stuck |
| | Press 2, right-click a rally point | A rally order | |
| Win together | Nuke the squad: 3, N, click the squad | The squad is hit | The nuke only exists from this step on. A miss gives another one; a squad that the army kills first comes back |
| | Call your partner: Alt and a click on the enemy bunker | A signal on that bunker | 14 partner soldiers stand beside their bunker. They answer in words, as in a match, and come. After 9 s, or after a click without Alt, a line names the button above the minimap as well, because some Linux desktops keep Alt and a click for themselves |
| | Attack the last bunker together: 1 (everyone, also the new soldiers), A, click beside it | Bunker destroyed | The partner attacks when the player does. The bunker has 6,000 health; the last card says that real ones last much longer |

When the bunker falls, the tutorial ends like a match ([menus.md](menus.md#the-end-of-a-match)): "Victory" stands above the place where it fell, then the last card comes up below it, where a match has its results. The card gives the first medal and the first crate ([collection.md](collection.md)), lists the six key combinations, says what is different in a real match, and offers "Play a real match" (on Easy), "Main menu" or the tutorial again. Whoever skips the last step gets the card without a victory.

**Rules the tutorial follows.**

- **A lesson is a picture, one or two short sentences and one row of keys** (since 2026-12-26). The picture shows what it is about, in the owner's color: an enemy bunker, your soldiers, the nuke, your partner. The sentence says what and why and names no key. The row says what to press, one key after the other: the next one is lit, a pressed one gets a tick. Two lines are the most, and `tests/tutorial.test.ts` checks all of this. Before, a lesson had a heading, a sentence with the keys inside it, a sentence of why and a list of tasks that repeated the keys.
- **A lesson points at one thing at a time** (since 2026-12-26). While it runs, the lid above the tabs does not explain the order as well, the tile that is kept free for a Howitzer is only marked under the mouse, and the name of the enemy bunker stands above its health bar instead of on it.
- What is mostly done already is only asked for when it is not: "1 Army" shows once the army is no longer selected.
- **A lesson that is done stays as long as it takes to read** (12 letters a second, `TIPS.letters`), with *Next* in the place of *Skip step* for whoever has read it. The camera stays as well. Until 2026-12-27 every one was gone after 1.3 seconds: nobody could read what came of it, and the camera left the player's first nuke while it still burned ("the best moment of the game, and I am dragged away from it"). So the words are short, too: one sentence where there were two. The attack order is only answered with "There they go": the fight that belongs to the next lesson does not wait until somebody has read more. What there is to remember about it follows after the fight.
- Each step advances on the action itself. Actions done before a step starts do not count. If a precondition is missing (nothing selected), a yellow sentence takes the place of the lesson's own and says what to press first. The same line catches the usual wrong inputs: the wrong mouse button, walking instead of attacking, shooting at the training bunker too early. In steps that need the army, a click on empty ground does not deselect it. The note that the training bunker is locked comes once in a step and twice in all, and never covers the hint of the step.
- Everything can be done with the mouse alone: the button a step needs on the console is lit as a whole, with the same white key as in the card, until it was pressed. The pictures of keys in the card work like the keys.
- If the Builder is pulled off the new bunker, it goes back by itself. The nuke lesson picks a spot away from the player's buildings (`TUTORIAL.nukeSpots`). The expert switch is left out of the tutorial.
- Every step can be skipped; "Leave" returns to the start screen.
- Never punish: the player's finished buildings cannot be damaged, and the training bunker cannot fall before the last step.
- A circle or a square on the floor, with a name above it, shows the place in the world: green to go there, red for an enemy. It lies under the soldiers, like every circle that shows a reach. When it is off screen, a pin with its name sits at the edge of the screen. New players have not learned to scroll yet, so when a step's marker starts off screen the camera glides there once. `src/tutorial/frame.ts` finds the place: clear of the panels, and with room for a signal above the enemy bunker.
- **A lesson looks as closely as a match** (since 2026-12-26), closer at the first bunker and the first soldiers, and it goes back only as far as it takes to show what belongs together: the army and its target, or the partner's soldiers and the bunker (`camera` in a step). The next lesson comes close again, unless the player has chosen a zoom of their own. Before, the first lesson zoomed out until the far enemy bunker and the army were both in view, and the whole tutorial stayed that far away: soldiers were little more than half as large as in a match, and the first enemies were a red circle in the dark.
- The card hangs from the middle of the upper edge, and a line along its lower edge shows how far the tutorial is, in its three parts. Notices move below it while it runs. It never covers the minimap, the selection panel, the command card or the resources.

**Code map.** `src/tutorial/steps.ts` (the step list), `director.ts` (step state machine, no DOM, runs in sim tests), `setup.ts` (world layout and scripted actions), `ui.ts` (the card of a lesson, the lit button on the console, the last card), `draw.ts` (circles and squares on the floor, names, the pin at the edge), `tutorial.css` (the look of the cards; colors and plates are those of the match HUD), `index.ts` (glue to Game through the `Scenario` hooks in `src/scenario.ts`: `circles` and `squares` go to `src/render/reach.ts`, which both renderers draw). Positions and numbers are in `TUTORIAL` in `src/config.ts`.

**Testing.** `tests/tutorial.test.ts` covers setup, each kind of trigger, skipping, protection, nuke targeting, and a full scripted playthrough. `node tools/tutorial-e2e.cjs [url] [screenshotDir]` plays it in a headless browser with real key presses and clicks (the script moves the camera itself) and fails on console errors.

**Measuring.** Each run stores its per-step times and skips in local storage under `zc-tutorial-last`. No playtest with a real new player has happened yet, so the step order and wording are untested hypotheses. First things to watch: whether players read the prompt card at all, and whether step 3 (A then left-click) causes hesitation.

## Easy difficulty as an onboarding tool

**[Judgment, see D9 and ai.md]**

- AIs leave the bunkers of the human and of their partner alone for the first 10 game minutes.
- AIs fight each other at least as much as they fight the human.
- The first attack works: until a first building falls to the player's team, or for 8 minutes, the AIs leave their bases nearly empty ([ai.md](ai.md#easy-is-careless-at-first)).
- There is always a fight in the middle, and it is one a beginner can win: each AI sends a group of 18 there and keeps the rest at home.
- AIs keep their first nuke until 15:00, unless they are about to lose a bunker.
- AIs stay in lost fights too long, so the player gets the kills.

**The fight in the middle.** The tip `plan` sent a new player to the middle on Easy too, until the first attack worked and `first` took its place, but until 2026-12-25 nobody else went there on Easy: the AIs found no bunker close enough to attack and stood at home with a full army. **[Measured]** 2026-12-25, `tools/beginner.ts --style tips` on Easy, which now does what that tip says, 8 matches per column, all of them won, medians in game minutes:

| | Alone, AIs stay home | Alone, AIs send groups | With a partner, AIs stay home | With a partner, AIs send groups |
| --- | --- | --- | --- | --- |
| Minutes without a fight, of the first 10 | 10 | 0 | 10 | 1 |
| Kills and losses at 5:00 | none | 163 and 68 | none | 144 and 93 |
| Second bunker | 13.3 | 8.0 | 13.8 | 8.4 |
| First enemy bunker falls | 16.5 | 9.2 | 18.1 | 11.9 |
| Match won | 27 (23 to 37) | 15 (12 to 18) | 27 (26 to 35) | 21 (16 to 24) |

The tip is worth following now. Whoever ignores it and goes for the nearest enemy bunker with every full army has lost 130 soldiers at 5:00 instead of 68 alone, and 126 instead of 93 with a partner. It decides no match, though: 8 wins of 8 in both modes, after 20 minutes alone and 15 with a partner.

**The step after Easy.** Whoever wins on Easy is offered Normal next. In pairs that was a wall: the scripted beginner won 3 of 24 matches there, so on Normal, too, the player's computer partner now plays one level above the enemies. With it the beginner wins 16 of 24, and none of 8 when it does nothing ([ai.md](ai.md#a-persons-partner)).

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

**Second round**, same day, three new helpers on the rebuilt tutorial and the new tips, playing as an adult who only knows Candy Crush, an impatient 12 year old, and a student who plays League of Legends. All three finished the tutorial, and the goal was clear to them in the first match. Nobody won that match (stopped at 8, 14 and 29 minutes). This was before the partner and idle soldier changes of PR 81.

| Where they got lost | What was done |
| --- | --- |
| Tutorial: a left click dropped the army, and the hint did not say "wrong button" | Selection stays, and the hint names the right button |
| Tutorial: spent the bunker money and waited 4.5 minutes | Minerals are kept at the price |
| Tutorial: used the nuke early, shot at the locked bunker for 2 minutes, had steps completed by accident | Nuke comes with its lesson, a "locked for now" line, squads come back |
| "Arrive with a full army" said to somebody who did | The advice looks at the army size, and at orders to shoot only a building |
| Attacked the same crowd over and over | "Try another plan" tip after two lost fights |
| The tip box caught an attack click, "Turn off tips" covered the text | Clicks go through tips; the link sits above the box and only shows from the close button |
| "Destroy 6 enemy bunkers" went up to 13 | The goal counts teams; the bunkers are only colored marks |
| Enemy teams rebuild faster than a beginner destroys them on Easy | Open, handed to the thread that works on the computer players |

**Third round**, 2026-12-25, after Easy was retuned (PR 88). Two new helpers played a whole first match in teams: a student who wants to win and a casual player who acts every 20 to 40 seconds. Both won, at 19:57 and 20:46 on the match clock. The middle felt about right, the end easy, and the first 8 minutes frustrating: each lost three or four armies before the partner joined in.

| What went wrong | What was done |
| --- | --- |
| Attacked with half an army and lost it in seconds | `gather` tip: wait until the army has grown |
| "Attack a bunker, and your partner's army joins you" was not true early on | The tip says to attack where the partner's army is. Joining earlier is a wish to the gameplay thread |
| "Try another plan" came late, after nukes, to a player who was winning | It counts armies lost in a row, leaves nukes out, and starts over when an enemy bunker falls |
| An army died in an even fight without any message | Now explained |
| "Spread out" helps nobody who was never taught how | "Keep it moving or send it in two groups" |
| "Aqua used a nuke!" looked like danger | No longer red for a partner |
| Kept buying upgrades and got the second bunker after 8 minutes | "Save up" now comes after three levels, not five |

**A beginner's odds** (`npx tsx tools/beginner.ts`, a scripted player who only does what the tips say, against Easy). Free for all: 3 wins of 3, after 6 to 9 game minutes. Teams: no win by 50 minutes (one game), and players who never upgrade lost after 25 to 38. Very few games, but a first team match looks much longer and harder than a first free for all.

Repeated after PR 81 (smarter computer players, a partner that joins in), again on Easy and few games. Teams, following the tips: out after 9 and 10 game minutes in two games, still fighting at 25 in two others. Teams, only saving for a bunker: out after 9 and 10. Teams, doing nothing: out after 27 and 30. Free for all, following the tips: one win at 9, one undecided at 25. So on Easy, attacking early can get a beginner knocked out sooner than doing nothing. That is the most important open problem of the first match, and it is with the computer players, not the help.

**[Measured]** 2026-12-25, after Easy was made easier (PR 88) and the computer players learned to keep an army together. The same scripted beginner in 2v2v2v2, following the tips: on Easy it won all 23 matches of four versions, most of them after 13 to 34 game minutes. On Normal it lost 4 of 4 against each version, but it stays in longer: out after 13 to 28 minutes against the computer players of the day before, 21 to 55 once they kept their army together, and 26 to 50 since a beaten army recovers first. So Easy is the level for a first match, and Normal is for somebody who also picks fights.

**Fourth round**, 2026-12-25, on that day's version, from the landing page on. Three new helpers: a student who plays League of Legends, a casual 40 year old who acts every 20 to 40 seconds, and an impatient 12 year old. All finished the tutorial (match clock 1:44 to 4:07). Two won their first Easy team match, at 18:13 and 34:19; the third was far ahead at 10:06 when the budget ran out. The middle felt right and the end too easy, but the first 6 to 10 minutes were again frustrating: every helper lost one to four armies at an enemy corner.

| What happened | What we changed |
| --- | --- |
| Stuck: sent the Builder to the circle, and nothing said why that does not count | The hint names the Builder and says how to get the soldiers |
| Stuck: soldiers took the crystal while the lesson still said to look for it | Taking it finishes that lesson |
| "That bunker is locked" stood there in almost every step and hid the real hint | Twice in all, behind the hint of the step |
| A right-click pulled the Builder off the new bunker, which was never finished | It goes back by itself, and a hint says to press 2 first |
| The nuke lesson took place on top of the player's new bunker | It picks a free spot |
| Clicked the pictures of keys, and found no outline on some buttons | Pictures of keys work, and every button a step needs is outlined |
| Took "Expert, free" for a gift | Not in the tutorial. In a match it is a switch now, like those in the settings, and the message says what changed |
| First armies died at an enemy corner, and the tip to wait came when the fight was lost | `gather` comes before the first attack, and `plan` says to fight around the middle first |
| "Your army is as big as it may get" at 43 of 55 soldiers; "send minerals" right after getting some | Tips go away once they are not true any more. No `send` tip after a gift |
| Called the partner and attacked before it was there | The tip says to wait until that army arrives |
| The landing page said a nuke "lands the moment you launch it" | It says that the Builder walks close first |
| A nuke killed a good part of an army, and the explanation left it out | Named from 35% of the losses on, was half |

Whether the two tips against early losses help real people is not tested. What `plan` needed to be good advice, and what it does for the scripted beginner since then, is under [Easy difficulty as an onboarding tool](#easy-difficulty-as-an-onboarding-tool). A tip cannot fix it alone: `tools/beginner.ts` also needed 7 to 11 game minutes for its first enemy bunker. Saving for a second bunker instead of upgrading first did worse there (0 of 3 matches won by 25:00, against 2 of 3), so no tip suggests that.

**Fifth round**, 2026-12-25, with the careless start on Easy. Three new helpers in a first Easy team match, without the tutorial. The first enemy bunker fell at 3:01, 3:29 and 5:50 on the match clock, against 11:17 and 15:22 in the round before. Two won, at 14:10 and 14:32, and the third was ahead at 10:22 when the budget ran out. They called the first minutes fun. What they tripped over:

| What happened | What we changed |
| --- | --- |
| Enemies on Easy used nukes from 1:30 on to save a bunker | Not before the first building has fallen |
| Tips to attack, or to call the partner, came while both were attacking already | They stay away then, and go away when it starts |
| "Your army of 10 is gone" while 50 others were fine | "You lost 10 soldiers there" |
| "33 new soldiers are not in your group" | They are not called new any more |
| The nuke tip did not say that a nuke hits your own side | It does |

After those changes a fourth helper took the first bunker at 2:38, lost a whole army to the next team at 3:27 and called it fun and rarely dull. When the budget ran out at 12:53 it was far ahead. Its findings are in as well: no "Try another plan" in the middle of an attack, and the texts promise faster soldiers from a second bunker, not a bigger army (the limit only goes from 50 to 55).

Open: the partner does most of the killing, a bunker at 4% was repaired in a minute and a half with nothing on the screen saying so, and a bunker cannot be placed on the minimap.

**Sixth round**, 2026-12-27, the first one with the HUD of round two (PR 218 to 384). Two new helpers: a 36 year old who plays Candy Crush, with the tutorial first, and an impatient League of Legends player who skipped it. Both played teams on Easy at 1366x768. The first won at 16:58, the second was far ahead when the budget ran out at 12:32. Goal, selecting everybody, attacking and minerals were clear to both within the first minute or in the tutorial, mostly from the white frame around the next key. What cost them the most:

| What happened | What we changed |
| --- | --- |
| Their own nuke "did nothing" for ten seconds, and then hit their own side | [Its circle stays on the ground](../visuals/hud.md#a-nuke-that-was-ordered) and counts down |
| Enemy nukes took 25 to 39 soldiers at a time, "Keep your army moving" felt unfair | It says that this enemy has none left, and the tutorial says that everyone starts with one |
| The first 500 minerals went into small upgrades. The tip to save for a second bunker came 75 seconds later | It comes [at that moment](#in-match-help), and so does the one that says how to build it |
| "They shoot only the bunker now" stayed after they had done what it says: "Did I do it wrong?" | A tip and a report go as soon as the player does what they say. A report comes back when the same happens again |
| Both saw 50/50 turn yellow and did not know what that means | "Your army is full, so no new soldiers come" |
| Crystals were left lying, because nobody wanted to send the whole army | The tip says how to send one soldier, and another one how to lead only some |
| Enemy bunkers grew from 4 to 12 while they fought at one place | An enemy's building site is pointed out while it is weak |
| "Twice shows where it is" on the tabs: one of them read it three times before it made sense | "Press twice to see where it is" |
| "Weak vs": who, me or them? | "Beats Troopers", "Loses to Brutes" |
| "Second ring: Raiders": "What ring? I see squares" | The card of a tile is called "Raider tile", and a bunker that is being placed says "Makes Raiders" |
| "+5 supply": nobody knew the word until the seventh minute | "Your army has room for 5 more" |
| "Aqua: Pull back" from the computer partner was taken for an order | "Aqua: Pulling back" |
| One took "+500" over a bunker for their own for 14 minutes, although it went to Aqua. The two blues look alike | "Aqua +500", and smaller than the player's own numbers |
| "No idea how far I am from winning" | "Amber has been eliminated / 5 enemies left" |
| A building site had two bars, and both had to guess which one was the work and which the health | One pale bar. The health bar comes when somebody shoots at it |
| In the first picture of a match "the bottom row (with MY house) was covered by the bar at the bottom" | The match screen [comes in later](menus.md#the-opening-of-a-match), when the camera is nearly down |
| In the tutorial the camera left as soon as the second bunker was ordered: "I would have liked to watch it being built" | Both bunkers stay in the picture, also for the next lesson, whose lines start at both |
| "Somebody repaired it. All my work from minute 4 is gone. I saw this by chance." The round before had the same | A tip says so when they see the bunker again, and what helps: stay until it falls, or shoot the Builder |
| Their own bunker stood damaged and the Builder idle beside it. They left it so | A tip says how to repair, and how to have it done always |
| "The enemy bunker is hidden behind the panel at the bottom", after a jump to their soldiers | [A look at a fight](controls.md#groups-and-jumping) shows both sides of it |
| One had asked Aqua to defend, walked on alone and lost half the army: "the screen did not tell me that she stays" | The line at the top left says "Aqua: Staying to defend" as soon as the player's own army has left |
| Cards came up over their fights by themselves, because the mouse still lay where they had clicked. "10 of them fight like 8 of your Troopers" was one of the best sentences for one of them, and in the way half a minute later | [One move, one card](../visuals/hud.md#messages), and in a fight once in two minutes for each kind of enemy |

**Seventh round**, later on 2026-12-27 (PR 408). One new helper who mostly plays shooters on a console, with the tutorial first and then teams on Easy at 1512x982. They won at 10:42 with 391 kills. The opening ("best picture of the whole game for understanding"), what a tile makes ("that sign is the best thing so far"), "Hits 15 of your side" under the mouse and the tips above the tabs helped the most. The four enemy nukes killed about 115 of their soldiers and were the one thing that felt unfair; there is no warning because the original has none (Noah).

| What happened | What we changed |
| --- | --- |
| The tutorial left the first nuke while it burned, and no "done" sentence could be read | [They stay](#interactive-tutorial-built) as long as it takes to read them |
| "Less detail, smoother match" in the middle of the second lesson: "I did not ask for that. What less detail?" | It stands in the settings |
| "Meeting point" in the lesson, *Rally* on the key | "Rally point" in both |
| "Your nuke hit. 0 kills, +0 minerals": "That sounds like I failed, but the bunker is at 3% now!" | "It has 28% left", see [messages](../visuals/hud.md#messages) |
| "You lost the watchtower", while Aqua stood in it | It counts for the team |
| *Nuke ready* among the upgrades while it was already on its way | Both of its keys say "in 12s" |
| "2 buildings" in the results: "I built two bunkers, right" | "destroyed", beside the kills |
| The numbers in the list of the results had no name | "Score" stands above them |
| "Aqua got the 500, not me. The last shot, or who did the most?" | The reward of a selected enemy bunker says "for whoever lands the last hit" |
| They never knew what "elite" and "Howitzer" are, and saw the tank for the first time in a crate after the match: "If I had known that *Elite* gives me THIS, I would have saved up for it" | Open |
| Never understood: why load soldiers into a bunker, *Retire*, *Blow up*, "+0.08 range", the corner bays | Open |
| Fifty of their soldiers stood behind Aqua's at a bunker and did not shoot, and one nuke took them all | Open, a matter of how armies move |

**Soldiers inside a bunker** were never mentioned before 2026-12-25, although the first four places are free. **[Measured]** by the match pacing thread in small scenes, 60 attackers against 30 defenders at a bunker: 39 attackers are left with nobody inside, 32 with two inside (as many as with 38 defenders outside) and 27 with four inside (as many as with 42). So one inside is worth about three or four outside. The tip `inside` says so in the quiet after an attack, because during one there is no time to read it. Not tested with players yet.

**Going on with upgrades** decides whether a beginner alone wins on Easy. **[Measured]** 2026-12-25 on main eef0fd0, 8 matches each. "Without" is the script as it was, which stopped at level 4 because no tip said anything else. "With" follows the new tip `levels`, which comes right after the second bunker:

| | Without | With |
| --- | --- | --- |
| Free for all, Easy | 1 win, 7 undecided after 45 minutes | 8 wins, after 17 to 36 minutes |
| Teams, Easy | not played | 8 wins, after 13 to 26 minutes |
| Teams, Normal | 8 losses, out after 33 minutes (median) | 8 losses, out after 39 |

Until soldiers stopped shoving enemies aside (PR 164), an early attack on a bunker succeeded more often, and the same script won 7 of 8 free for alls on Easy after 9 to 20 minutes without that tip. A tip that waited until the enemies' soldiers were clearly stronger came too late: 3 wins of 8.

## Measuring it

**[Researched: measure tutorial completion and early drop-off]** **[Judgment: how]**

- Add a dev-only overlay (behind a URL flag like `?debug=1`) that records, per session in local storage: time to each hint's "done" action, whether the first match was finished, and the match result.
- Playtest checklist for any change to the first minute: watch a person who has never seen the game, say nothing, and note where they hesitate for more than 5 seconds. Write findings into this doc.
- Targets: all of steps 1 to 3 done within 45 seconds; first extra bunker before 5:00 on Easy; a new player finishes their first Easy match (win or lose) rather than quitting.
