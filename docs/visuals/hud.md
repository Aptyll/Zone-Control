# HUD and screens: the Light Lines look

How the console, minimap, scoreboard and full screens look, and how to add to them. The layout follows the original game's (bottom console, minimap at bottom left with the clock above, group tabs, selection panel, 5 by 3 command grid, resources and scoreboard at top right). **Do not move those parts without asking Noah.** All art is our own.

## The idea

The HUD is made of the same things as the arena floor: slabs of dim gray, black seams between them, corners cut at 45 degrees and thin inlaid lines. In a match they are set into [a frame of steel](#steel), so the console is one piece. It is dim and still, so units and team colors stay the brightest things on screen. How that works in the match console: [Slabs](#slabs).

**Aim for an invisible interface** (Noah, 2026-12-25). Show only what the player needs at that moment, and take away the rest: no text that good players would call redundant, no background where a number can stand on the battlefield by itself, and nothing that changes size while it is in use. The resources at the top right are the model: two pictures and two numbers, no plate, each in a slot as wide as it can get, so nothing moves when a number changes. How many nukes are ready stands on the Builder's nuke button, like in the original.

## Rules

0. **Invisible first** (Noah, 2026-12-25). The match screen shows what a player reads or presses all the time, and nothing else. What is needed once in a match belongs in the [menu on Esc](../design/menus.md#the-menu-during-a-match), and what is needed once ever in a tip.
1. **Surfaces.** On the match screen everything with a surface is a [slab](#slabs). Full screens and drawers still use the older plate: `--plate` fill, `--seam` edge, one inner line in `--line`, 3 pixel corners. No glow and no blur anywhere.
2. **Your color means yours.** `--you` is the player's team color, set by `hud.ts` on the HUD root. Use it only for what is active or belongs to the player: the open tab, a chosen option, your symbols, the main button.
3. **Colors belong to the players, and the HUD is neutral.** White is what counts now, pale gray is the rest, dark gray is what is not possible. Every other color looks like one of the eight players, so there are only three signals: **red** is trouble now, **yellow** asks for attention soon (a hurt soldier, an idle Builder when there is money for a bunker), and **green** is what an upgrade adds. Prices are white with a blue crystal in front. Health has no color either while there is enough of it: the line is pale and gets shorter, yellow from 60% down and red from 30%, everywhere in the console. (It was green like the bars on the board. Five green lines at once were the loudest thing in a panel where nothing was wrong.)
4. **One main button per choice** (`.big-btn`). It has the cut corners of a bunker roof and the team color. Everything else is a quiet `.ghost-btn`.
5. **A player is an octagon** in their team color: a plain one on the small boards of the menu, and the frame of their picture where people meet, as in the lobby, the opening and the results of a match (`playerFace` in `src/collection/faces.ts`).
6. **Rings are tiles.** Where a ring is named, draw it as its floor tile: panel color, inlaid line, dark seam (`.ring-tile`).
7. **Form controls are ours.** Checkboxes and text fields use the well and plate colors, never the browser's look.
8. **Type.** Rajdhani for everything. Orbitron only for the logo and the Victory or Defeat title. Every number that changes while somebody looks at it gets `font-variant-numeric: tabular-nums`, so it stands still. Rajdhani has no such digits, so we made them from its own (`tools/digits-font.py`, `src/fonts/`). The match screen has **four sizes and no others** (`tests/styles.test.ts` checks it): 24 for minerals, soldiers and the name of what is selected, 20 for names and numbers, 16 for sentences and lists, and `--small` for keys and for the word under a number or a sign. `--small` is 13, and up to 14 in a small HUD, so it shrinks less than the rest. There were ten sizes once, and side by side 13, 14 and 15 only looked careless.
9. **One sign, one meaning.** The crosshair is the Snipers and the shield is the Brutes, on every tile, tab and bunker, so neither may mean "attack" or "defend" as well. Attacking is the rifle and holding a place is the wall, on the order keys as on a partner's signals. Look through `src/ui/icons.ts` before you draw a new sign. **One thing, one name**, too: what makes all shots stronger is *Damage* on its button, in the unit display, in messages, tips, the team panel and the settings. An upgrade has a single `name` in the config, short enough for its button (eleven letters, `tests/doing.test.ts`). Until 2026-12-25 it was *Weapons* on the button, *Infantry weapons* in the message and *damage* in the unit display. Soldiers are soldiers, never infantry or units.
10. **A class name belongs to one style file.** Every style file applies to the whole game, so a second `.row` somewhere else changes yours. Give a class a name of its own (`.history-row`) or name the place first (`.my-page .row`). `tests/styles.test.ts` finds the names that two files fight over.

## Slabs

`.slab` in `src/style.css` is what the match console is made of: tabs, blocks of the selection panel, orders, the minimap, tips, the card at the mouse, the controls of a replay. (Agreed with the look of the board on 2026-12-25, so both are the same material.)

- **One slab is one thing.** Every slab brings its own dark edge. Side by side, two edges make one seam, two pixels wide. So there is never a slab on a slab, and no frame but the steel around all of them. (The seams were four pixels of black until 2026-12-25, like the gaps between tiles, and the lines between things were louder than the things.)
- **A group ends in cut corners**, always by `--cut`, and only where it reaches out into the battlefield. In the console the steel finds them. For everything else name them on the element: `data-cut="tl tr br bl"`, or `cutCorners` in `src/ui/parts.ts`.
- **The console stands on the lower edge of the screen**, like the original's, and minimap, tips and orders all end at the same height. Before that every part floated a few pixels above the edge and ended somewhere else, and four near misses side by side looked like four accidents. The sizes are the first lines of `src/style.css`: `--in` is where the parts begin inside the steel (`--rim`), `--map` is three orders high, and `--panel` with `--tab` is what is left below a tip.
- **What can be pressed is lighter than what only tells you something, and stands out.** Orders and the partner's buttons are a step lighter, with light on the upper edge and a dark side below that gets thinner when they are pressed (`--deep`). The clock and the minimap are sunk: the steel throws a shadow on them. The unit display is flat and darker. A new player has to see where to click before reading a word. One step is enough: orders have the steel of the open tab, not a second one. (Until 2026-12-25 they were two steps lighter, the brightest area of the screen in every picture, and looked like a part of another game.) The [tabs](#tabs) say it in another way: the open one goes on into what it opened.
- **Light comes from the upper left**, on the slabs as on the board: a lit edge above and at the left, a dark one below and at the right.
- **What a slab wants to say, it says with its inlaid line** (`--ring`), like the tile of a bunker does. Chosen: your color, with a little of it on the face too (`.on`). **Trouble is the exception and turns the whole face red** (`--mood` and `--lit`): on a tab for as long as a bunker is in danger, on a message only for a moment. The tutorial points with a green line.
- **A key in a sentence is a small dark box with its letter**, never a plain one: "press N" and "(Esc)" had to be read to be noticed. Write `{nuke}` or `{Shift}` in the text of a message, an answer, an order's tooltip or a tip, and it becomes that box (`withKeys` in `src/settings/keys.ts`), with the player's own key.
- **A lit key means: press this now.** On a button keys are small quiet letters in the upper left corner, without a box, because somebody who knows them does not look there. A tip lights the one to press next: a pale flag in the very corner with a dark letter, among the tip's words and on the tab or the order that it presses, and nothing else on the screen looks like that. The sign on that button moves aside for it. The HUD finds it from the keys in the words (`nextKey` in `src/ui/tips.ts`, `Hud.showGlow`), so a tip only has to name its keys in the order they are pressed. One that has done its work goes dim, and the next one lights up. White corners around the whole button were used before: they said "look here", but not what to do.
- **The grid.** An order takes one cell (`--cell`, 76 pixels). A tab and a block of the selection panel are one unit wide (`--u`, 148 pixels, less in narrow windows). The tabs and the panel below them are always exactly as wide as each other. Heights: the tabs are `--tab` (44), the panel below them `--panel` (128), minimap and orders `--map` (three cells, 228), and what stands on top of those, like the clock, `--ledge` (32). Give a new part of the console a size out of these.
- **Every line is sharp, in every window.** See [Sharp lines](#sharp-lines).
- **The console lies a little above the board and casts one soft shadow** to the right, where the shadows of the soldiers fall too. The steel draws it. **What comes and goes above the battlefield is one kind of plate**: news, tooltips, the card at the mouse, the words beside a pin and the label over a building that is being placed. All of them have cut corners, a black edge, a thin line of the same steel and the same shadow. On the board `drawPlate` in `src/team/draw.ts` draws it. In the HUD it is a filter (`--drop`, which counts the blur half as wide) on a box **around** the plate, because the cut corners of a plate cut off its own line and shadow as well. A filter costs something in every frame, so it is only for what is small. To check a shadow, paint the ground pale (`#hud { background: #6a727c }`): a gap, a step or a pale sickle at a cut corner is easy to see there, and on the dark board it only looks a little wrong.
- **No shade behind the console.** It was tried with a strong shade, a weak one and none, on a busy fight: the slabs stand out by themselves, and the battlefield keeps its light down to the lower edge of the screen.
- **Colors.** The HUD uses quieter player colors than the battlefield (`TEAM_HUD` in `src/render/palette.ts`), because its surfaces are larger. The minimap's are in between (`S.player`). Words are thin and lose their color first, so names and scores have a fuller set (`TEAM_INK`). Icons are pale gray, whoever plays. Good, warning and bad are `--good`, `--warn` and `--bad`, and `--alarm` is the red face of a slab in trouble: a cold, deep red, because the lighter one turned brown on the dark slabs and looked like rust.

### Steel

`src/ui/steel.ts` draws the steel around the console: one piece at the lower left, around the minimap, the clock, the tabs and what they opened, and one around the orders. Its look is in `LOOK` at the top of that file, its width is `--rim`. Before it, a fresh look at the finished parts had said: each one is good, and together they are many dark boxes. In a blind comparison of the same moments of the same matches, a critic who did not know which was which gave the steel 7.5 for craft and 7 for beauty, and the boxes without it 6.5 and 6.5, but called the boxes calmer (8 to 6). Its corner pieces are smaller since then.

- **It goes around whatever is there.** It looks at the parts after every change and until they have stopped moving, so it rises with a tip and closes when the unit display goes. Nobody has to tell it about a new part: a `.slab` inside one of the boxes that `src/ui/hud.ts` names is enough.
- **It stays parallel to the parts**, five pixels wide on every side, also at the edges of the screen. Where one part ends higher than the next it slopes down at 45 degrees, and a slope is never larger than the clock is high. Where the parts end their corners are cut, and the steel cuts a little more, so both lines stay parallel.
- **Quiet, or it is a picture frame.** Dark, brushed so finely that it is only seen up close, one thin light on the edges that face the light. It was twice as bright at first, and then the frame was the first thing one saw; darker than the board, and the next fresh critic said that the metal was too thin and too dark to be metal at all. It is in between now. How bright: put the console over the darkest and the lightest ground of the board, at real size, and it has to be one clear object on both, while one still looks at the soldiers in it first. No screws, no slots, no line in the player's color: tried, and each was one thing more. Warm ivory writing on the cold steel was tried too: it only looked dusty.
- **The brush goes along each bar**: from left to right, and on the upright bars beside a part from top to bottom. Lines across a bar of five pixels are only noise. The lowest bar runs out into the dark (`LOOK.below`), because the console goes on below the screen, and a bright line along its edge looked like a mistake.
- **It is solid.** A click on it never orders the army behind it. Clicks on the rim right beside a key or the minimap count for that, so the very edge and the corner of the screen still work.
- **It costs nothing extra.** It is painted once, and only when parts change. Without a graphics card the browser needs 3 ms per frame to put the page together, as before, and with a tip in view 5 instead of 16, because the shadow of a tip was a filter that was drawn again in every frame **[Measured]**.

### Sharp lines

The HUD gets smaller in small windows and larger on large screens (`--ui`). It used to be drawn at one size and then scaled like a picture, so on a laptop every line of two pixels became 1.7 blurred ones. Now `src/settings/uiScale.ts` gives it `zoom`, which lays it out at its real size, and rounds everything that lines hang on to **whole pixels of the screen**: `--half`, `--thin`, `--thick`, `--cut`, `--cell`, `--unit`, `--panel`, `--tab`, `--ledge` and `--rim` (`EDGES`). So:

- Take the thickness of a line and the size of a block from these variables. A `1px` of its own is blurred again at 0.85 or 1.25.
- `--dot` is one pixel of the screen and `--room` the width of the HUD, both in HUD pixels.
- **Two traps** in other browsers, found by looking at Firefox and Safari's engine. A length that is registered with `@property` counts the zoom twice there, so do not register one. And Safari's engine compares the conditions of a container (`@container`) with the wrong size when that container's own width is a percentage or comes from a grid, so give it a width in pixels.
- Browsers that cannot do this get the scaled picture as before (`canZoom` tries it out).

## Motion

The times are at the top of `src/style.css`: `--quick`, `--settle`, `--arrive`, and one curve, `--ease`.

- **An answer comes in the next frame.** A pressed key is down at once, a new selection is there at once. Only what follows takes time: the key comes back up (140 ms), the pictures settle (120 ms), the line runs across the tab that opens (180 ms).
- **Things come from where they live.** News slide out of the upper edge and push the older ones down, and go back in there. Tips come out from behind the tabs. At the start of a match the console comes up from below in one piece, and the numbers at the top from above (`#hud.arriving` in `src/menu/intro.css`).
- **Motion says something, or it is not there.** A light runs once around an order that can be paid now and could not a moment ago (`can-now`). Trouble pulses twice when it begins. Teams that change places on the scoreboard fade in where they stand now. They used to slide past each other, and six names and numbers ran through each other. Minerals run to their new value within about a quarter of a second (`Counter`), and faster when they fall.
- **Nothing bounces, blinks for long or moves while it is read.** No endless loops: a tab in trouble used to have dashes that marched on, now it stays red.
- **One exception: soldiers are alive.** In the unit display they breathe, and every few seconds one of them looks around, never two at once. When you send them somewhere, they look there. StarCraft II's portraits move too. It is a head that turns by 7 degrees and shoulders that rise by less than a pixel, so it is there when you look at them and not when you look at the fight (`src/ui/living.ts`, numbers in `LIVE`). Without a graphics card, on the two lowest graphics levels and with "Screen shake" off they stand still.
- What changes by itself moves nothing. When a kind of soldier dies out, the selection panel changes without the settling that a new selection has.
- With "Screen shake" off, which is the default for people whose system asks for less motion, everything is in its place at once (`#hud.calm`).
- **Look at it frame by frame** before it ships: pause all of `document.getAnimations()`, set their `currentTime` in steps of 16 to 40 ms and put the pictures side by side.

## The mouse pointer

`src/ui/pointer.ts`. It is the one thing a player looks at all the time, and it was the arrow of the computer: small, flat and hard to find in a fight.

- **An arrow of folded steel** of the same family as the Move sign, about a third larger, with a black edge so that it shows on every ground. Its left half is brighter, because everything is lit from the upper left. It has no color of its own: colors belong to the players, and to orders.
- **It stays the same over a button**, like in other games. What can be pressed lights up under it, so everything that can be pressed needs a `:hover` look. Nothing in the game's styles asks for the browser's hand (`tests/styles.test.ts`). The landing page is a web page and keeps it.
- **At an edge of the screen it points where the camera goes.** The usual arrow hangs down to the right of its tip, so at the right and lower edges there was almost nothing left of it.
- A red crosshair attacks and green arrowheads send someone there. They are the same signs that an order leaves on the ground (`strokeOrder` in `src/render/feedback.ts`). Four small arrows hold the ground, with the middle button, and turn a soldier in the collection.
- It is drawn for the pixels of the screen it is on, never larger than 32 by 32: near the edges of the window, browsers put their own arrow in the place of a larger one.
- Somebody whose system uses strong colors (`forced-colors`) keeps the pointer of the system.
- Screenshots do not show it. To look at it, paint the picture from `getComputedStyle(element).cursor` where the mouse is.

## Scoreboard

Names and one score at the top right, best first, in each player's color, straight on the battlefield with nothing behind it: no panel, no shade, no title (Noah, 2026-12-25). With partners, every team has a line with its corner and total. A corner is no player, so that line is a neutral light gray. The player's own team has the only white one, and the other three step back, so "how are we doing" is one glance. (The line had the color of the better of the two, and so it changed color in the middle of the match.) What the score counts and how the original shows it: [original-reference.md](../design/original-reference.md#scoreboard).

- What stands on the battlefield without a slab (scores, resources, the partner's line, chat, the question of a big order) has the shadow `--legible`, its signs `--legible-sign`: nearly black right beside the letters, because an orange name can stand on an orange roof, and fading out from there. The edge is one pixel soft. With a hard one (until 2026-12-25) the words looked like subtitles. Try new shadows right on top of a roof and of soldiers in a fight, and measure them: beside the letters of all names over roofs in the same colors the contrast was 9.5 on average with the hard edge, is 8.5 now, and was 5.6 to 6.6 with shades that had no edge at all, where some names were hard to read.
- **Places change once somebody has been ahead for two seconds** (`ranking.ts`), by however little. So two that pass each other with every kill stand still, and nobody sees a list that is not in the order of its numbers for longer than that. Until 2026-12-26 a small lead had to last for twelve seconds, and a fresh critic counted the wrong order among the mistakes. **[Measured]** three matches of computer players, nine minutes each: 39 changes in ten minutes instead of 29, and a list is out of order for 3% of the time instead of 6%.
- A small button left of the first name minimizes it to an icon in the corner, and Tab does the same. Its tooltip says what the score counts. The choice is remembered for the next match.
- In a mixed selection Tab steps through the kinds of units instead, and holding it shows a minimized board until it is let go.
- Clicks go through the list to the battlefield. Only its button and a partner's name catch the mouse. The name shows both partners side by side, and a click looks at their army.
- It sits under the resource display, on the same two edges: names start below the crystal, scores end below the last digit of the supply. `--res-h` in `style.css` is the height of that. Numbers have the color of their player too, like the original. Pale gray ones were compared and are calmer, but then nothing ties a number to its name any more. The player's own line is bold, in its own color. (It was mixed with white, which made "You" and a light blue partner look the same: 2.7 apart in OKLab, 13 now.)

## Signals and the partner

Badges for signals are small dark slabs with eight corners, a line in the sender's color around them and a pale sign (`SIGNAL_ICONS`: the rifle and the wall of the order keys, an exclamation mark, two arrows). A bunker's roof is the other way round, a full octagon in the player's color with a dark sign, and until 2026-12-25 badges were that too: over a bunker, two of the same thing stood on top of each other. With its tip a pin is one piece (`plate` in `draw.ts`), and it has the calm color that everything in the HUD has (`TEAM_HUD`), so it never outshines the soldiers around it. **It looks the same everywhere**: on the battlefield, on the minimap, around the mouse and on the lid that says where to click, so one teaches the other. **The two buttons beside the clock** show the rifle and the wall as large as they can be, in the steel of the order keys, and their lower edge has the partner's color, because it is the partner who gets this order. (Until 2026-12-26 there was a small pin on each of them, with a sign of eight pixels in it that nobody could read.) A pin stands above a building's health bar, whatever the size of the building and whatever it says, or on the ground. **Its two or three words lie on a small dark plate that grows out of the pin**, made like a tooltip (`S.plate`), and the answer is a second line there. Until 2026-12-25 they were loose words with a black outline, which looked like subtitles, and "Pull back" and "On my way" at a bunker lay on its health bar and its roof. The plate is on the right side, or where nothing else stands. The label over a building that is being placed is the same plate (`label` in `draw.ts`).

**While its spot is out of sight, a pin waits at the edge of the screen, points there, and does not say "here"**: "Attack Fern's bunker", "Defend my bunker", or "Attack there" for bare ground (`SIGNAL_AWAY`). A pin that says "Attack here" in the middle of enemies, and means a place far above them, would send a new player at the wrong ones. **What somebody says is always written the same way**, a name and a colon: "Aqua: On my way", "Aqua: I need more soldiers first". **The newest counts**: where a player goes next takes the place of where they said they go, a partner's new answer takes the old one away, and a call for help stays for its time.

**One place has one pin**, whoever signals it: "You and Aqua: Attack here", or "You: Defend here" with "Aqua: Pull back" below it. The sign is that of the newest. Words never lie on other words or on a pin (`together` and `wayClear` in `signals.ts`). Before, the words of both were written over each other whenever a computer partner wanted the same as the player, which only pictures from whole matches showed. All numbers are in `SIGNAL_STYLE` in `src/team/draw.ts`. The two buttons are there only while a partner can see a signal.

**A pin has one shape in every direction, and stands beside its spot, never on it.** The badge turns with its tip while the sign stays upright, so there is no notch between the two when it points at something off the screen. On the minimap it stands above the place or the building too, and hangs below it at the upper edge. On the battlefield it does the same where the news would cover it. Until 2026-12-25 it lay on the spot there and hid the very bunker it was about.

The partner's line (`src/team/line.ts`) sits at the top left, where the original has its team panel: name, number of soldiers and a few words, without a background, like the resources on the other side. It is only there while it says something the player should know:

| Line | When (`ACTIVITY` in `src/team/activity.ts`) |
| --- | --- |
| **Bunker under attack**, in red | Several enemies shoot at one of their bunkers. Shows at once, before everything else |
| Attacking Fern | A good part of their army goes to an enemy bunker or fights there |
| Fighting Fern | They fight somewhere else |
| Coming to you | They are on the way to where you signalled, or to a bunker of yours under fire |

- A click looks at the place it talks about. The mouse on it shows what the original's team panel lists, for both partners side by side (`teamCard`).
- Every part keeps its place, and `Calm` keeps the words from blinking when a fight pauses.
- Sending minerals is a row in the Esc menu ([menus](../design/menus.md#the-menu-during-a-match)). It was a button here, and Noah had it taken off the match screen (2026-12-25).
- What a partner does is read from the match itself, so it works the same for a person and for a computer. There is no line in the tutorial, and none after a partner left, because their army is yours then.

### Chat

`src/ui/chat.ts`, only in online matches, above the minimap. Closed it is plain words on the board without a background, like the partner's line, and lets every click through. Enter opens it: then it is a slab at the edge of the screen with the last lines, which stay where they were, and one to write in, with the reader (Partner or Everyone) as a key beside it. Rules, muting and reports: [matchmaking.md](../design/matchmaking.md).

### When your own bunkers are gone

`src/team/watch.ts`. A player without bunkers is out, but the match goes on while the partner has one, often for minutes. The tabs, the resources and the orders go away then, because there is nothing left to command, and a small panel says what still counts: *Aqua fights on. If Aqua wins, you win too.*

- **Take command** comes first and is the only bright button. It is there while the partner is a computer: from then on the player leads that army, with its bunkers, upgrades and minerals. The console comes back with the whole army selected, so it shows by itself whose it is now. A partner who is a person keeps their army.
- **Attack here, Defend here** are the two signals from above the minimap, with their words. A computer partner follows them.
- **Follow Aqua** keeps the picture on what the partner is doing, or on their army. It starts by itself after three seconds (`WATCH.startAfter`), and ends as soon as the player moves the camera. Zooming does not end it.
- **Leave match** shows the results with the lesson first. *Keep watching* leads back.
- It stands beside the minimap, where the tabs were. Who is looked at stands above it, like above the controls of a replay, and help with a signal above that. The buttons never move for them. (In the middle of the screen it lay on top of the panel of a clicked soldier until 2026-12-26.)
- The panel gives way while soldiers of a partner who shares control are selected.
- Once the whole team is out and the player watches on, only the way out is left.

## Messages

`src/ui/news.ts` with `news.css`. Slabs like the console, and only there as long as they are needed. Where something is said depends on who it answers:

| What | Where | How |
| --- | --- | --- |
| **News of the match**: a building under attack, something finished, a partner's words | Hangs from the upper edge of the screen, in the middle; under the partner's line in narrow windows | `hud.notice(text, kind, { face, at, key, press })`. Two at most, the newest first |
| **An answer to the player's own click**: why it did not work, what to do instead | Right above the tabs, plain words on the battlefield like the scores. A soft shade behind them, because the circle of a nuke that is being aimed can run through | `hud.answer(text)`. Only ever one. Too few minerals also flashes the number at the top right |
| **What an order waits for** ("Attack: click the ground or the minimap") | On the tabs, like a lid. It takes the place of the tip. | `Hud.explain`. One line that says what to click. Each order explains itself four times (`READ`), in all matches together, and never to a player who turned the tips off. After that the lit button and the mouse say enough |
| **A warning about the spot under the mouse**: a nuke that would hit your own side | Above that lid, plain words | `OrderPrompt.warn`. Everybody always gets it |
| **A tip** | On the tabs, like a lid, as long as no order waits. A new one comes only when no news are being told, because nobody reads two things at once | `src/ui/tips.ts`, drawn by `drawTip`. A larger picture and two lines at most: one or two of words, or a heading and one line. So the lid always ends where the minimap does. If it is about trouble (`trouble`), only the picture's block is red, because it is advice and no alarm. After a lost fight the picture shows who did it, in their color: the kind of soldier that fired the most, a Howitzer, a turret or a nuke (`Culprit` in `src/ui/coach.ts`). Rules for the words: [onboarding.md](../design/onboarding.md#in-match-help) |

- **Give every message a face**: the picture of the building or unit, a sign, or for a player one of their soldiers (`aboutPlayer`), in the color of its owner. Then most messages need no reading. The face has a block of its own at the left, like the pictures of the selection panel (`aboutStructure` puts the sign of its soldiers on a bunker's roof).
- **A message is as wide as its words**, at most 440 pixels, and covers no more of the battlefield than that. **Two are one block**, as wide as the longer one, with a seam in between: when each had its own width, two that were nearly equal looked like a mistake. The block is measured when something is added and only ever grows (`fit` in `news.ts`), so nothing jumps when "×2" is added or when one of them goes. Longer words take two lines. What to press now stands at the right end, always as a key and one word: Space look, Esc menu, and Esc cancel for an order (`press` in `About`). A key alone did not say what it would do. (All news had one width of 400 pixels until 2026-12-25, and "Weapons complete" was a bar with two empty ends.)
- **Trouble flashes red twice when it comes** (`warn` and `bad`), for the corner of the eye. Then the slab is dark like the others, and a red line on its lower edge and the red block of its picture say what kind of message it is. It used to stay red all over, and three of them in a hard fight were the loudest thing on the screen.
- **Say nothing that can be seen.** A building that finishes or comes under fire on the screen gets no message.
- **Write nothing when a building falls**, whoever's it is. Noah decided it for bunkers (2026-12-25), because the original writes nothing about them [File], and the player's other buildings follow. The alert came when the attack began; after that the minimap, tab 2 and the scores show it, and losing one's own bunker has a sound.
- The watchtower is news once somebody has held it for three seconds (`TOWER_SETTLED`), because in a fight it changes hands all the time. And only the first two times in a match (`TOWER_NEWS`): once it said what the tower is for, the star on it and on the minimap says who holds it.
- The same message again is counted ("Your Raider bunker is under attack ×2") and stays in its place, so repeated clicks cannot push out real news.
- **The lid** (`#low` in `news.css`) is exactly as wide as the tabs and shares their seam, so tabs, unit display and advice are one block. It comes out from behind the tabs and goes back there. When one thing takes the place of another, only the words change. Until 2026-12-25 tips floated in the middle of the screen, in front of the player's army. With own groups in the row above the tabs it lies above those.
- **A tip steps back once it was read.** After three seconds to notice it and the time its letters take (`TIPS.noticed`, `TIPS.letters`), picture and words fade to about half, and three seconds later it is gone. Only when the player has begun to do what it says does it stay as it is and wait for them. Then the tabs have nothing on them for a while ([onboarding.md](../design/onboarding.md#in-match-help)): a tip that is always there is a part of the furniture, and nobody reads it. What it calls flashing on the minimap flashes as long as it is there, slower once it was read (`TIPS.pingLater`).
- **What a tip talks about lights up, and never gets fainter** (`.tip-glow`): a pale plate comes up behind the supply or the own team three times. It used to fade out and in, and a picture from a match showed the player's own team as if it were out.
- Nothing else goes where the news stands: a partner's pin at the top edge stays below it (`Hud.newsReach`), and a card at the mouse goes above the mouse before it covers a tip.
- `at` is where it happened. As long as the player has not looked there, Space goes to it and "Space look" stands at the end of the line ([controls.md](../design/controls.md#groups-and-jumping)). Leave it out for a place the player has never seen.
- Trouble in a place the player has not looked at stays 6.5 seconds instead of 3.4 and is the last to make room for others. Once seen, it goes.

### Upgrades that were just bought

The original raises StarCraft II's alert at the left for every level [File, Base]. Ours is a line in the same place, set into the steel above the clock: the sign, the name and the new level as its key shows it, a number in the player's color ("Range 3"), for three seconds (`src/ui/bought.ts`). It is exactly as wide as the bar with the clock, so the steel only grows upward for a moment. The line comes up out of the console and goes down into it again, and the steel follows in every frame. (A line that only fades leaves a bare plate of steel for half a second.) That bar is equally wide in both modes, although free for all has no signals in it. Buying more of the same changes the number in place, and there are never more than three lines. It stays away while the upgrades are open, because the button that was clicked shows the new level already. So it is mostly there for what "keep buying" buys, and for nothing in a replay.

## Icons

Everything in `src/ui/icons.ts` is **cut from metal**, like the slabs it stands on: solid shapes from straight lines and corners at 45 degrees on a 24 by 24 grid, with the light from the upper left. Faces toward the light take the text color around the sign, faces turned away half of it (class `d`). Thin outlines in the style of web pages looked borrowed, and got lost at small sizes.

- **Units** use the outlines of the floor's symbol for the ring that makes them (`UNIT_ICONS`), so the board, bunker roof, tabs and selection panel all say the same thing. `drawUnitIcon` draws the same sign on a canvas, for the small marks of a squad.
- **Unit portraits** (`src/ui/portraits.ts`, `.portrait`) show every kind of soldier and every building that is selected, in the player's color: one unit (`--u`) wide, and one and a half where only one thing is shown. It stands in a **window**: a hole in the slab with a light behind the head, and a seam between it and the words. Before, the picture faded into its slab, and dark armor on a dark plate had no outline. A bunker carries the sign of its soldiers on its roof, like on the board (`ring` of `picture`). How to render them: [forge-units.md](forge-units.md#portraits). A soldier whose owner chose a skin for it appears in that skin, also somebody else's, and also in messages and tips (`soldierPicture` and `wornBy` in `src/collection/look.ts`). How to render those: [skins.md](skins.md#portraits).
- **Buildings** have pictures too (`structPicture`), rendered from the very shapes that stand on the board, so a button shows what you will get.
- **Orders speak this game's own language**, not that of office software: a gauntlet stops, a helmet behind a wall holds, a helmet over a double arrow patrols, a rifle fires, the bunker's roof takes somebody in or lets them out, and closes. Before 2026-12-25 *Move* was the paper plane that sends mail, *Load* and *Unload* were the arrows of a download, and *Retire* was a power button. Build new ones out of the parts at the top of the file (`HELMET`, `ROOF`, `BUNKER`, `PLUS`).
- **A sign that stands for itself is steel, one in a list or between words is flat.** On the order keys (38 pixels), on the tabs and in front of the supply (24) the same signs are real pieces of folded steel with a short shadow (`steelSign` in `src/ui/steelSigns.ts`, or `data-steel` beside `data-icon`). Flat signs beside the rendered buildings looked like two different games. They are rendered from the very outlines in `icons.ts`: where a face in the light and one in the shade share an edge the steel is folded, so the light itself makes the two shades. Tips, messages and the card after buying an upgrade show the same piece as the key. Below about 20 pixels nothing is left of a fold. What cannot be taken back is red steel.
- **Render them** with `python art/forge/signs/signs.py` (Blender's `bpy` package, about a minute and a half). It writes one sheet, `public/forge/signs.webp`, in the order of `STEEL` in `icons.ts`. Its shape is in the numbers at the top of that file and its light in `studio`: one lamp, high up, and a hall that is nowhere dark. A lower lamp and a darker hall looked more dramatic when large, but at the size of a key the half in the shade was as dark as the key, so a flag became an F and a wall a floating strip.
- **Commands and upgrades**: add an entry to `ICONS` with `cut(faces in the light, faces in the shade)`, map the button in `CARD`, add the name at the end of `STEEL` and render the sheet again (a test asks for it). Look at it at 28, 18 and 13 pixels: what is thinner than two units or closer together than one and a half disappears.
- **Minerals** are one blue crystal with four sides, at the top right as well as in front of every price (`.gem`), so a new player links the two.
- **Medals** (`src/profile/medals.ts`) follow the same rules.
- Every command keeps its hotkey in the corner and its name below. The icon helps you find it again; the name teaches it.

## The selection panel

`src/ui/selection.ts` with `selection.css`, and the drawing of the marks in `roster.ts`. It is the same plate as the open tab above it, always exactly as wide as all tabs, and gone when nothing is selected. There is no bar behind the console: the battlefield reaches the bottom of the screen.

**One thing has one slab**, over the whole width: one soldier, one kind of them, or one building. It is always built the same way, so the eye learns it once. The **picture** has one and a half tabs and shows both shoulders. The words begin behind it, and from the top down they say **who it is** in the largest letters, because that is the first question, **how it is doing**, and its **numbers**, half a tab apart, white above their small gray words. The line between words and numbers is the health: hair-thin while nothing is missing, then pale, yellow and red.

**Several things have one slab each, and every seam goes on from a seam of the tabs.** Two share the width, three or more have one tab each. Until 2026-12-25 the seams stood in the middle of the tabs above them, and the numbers lay beside the words in two rows of three.

**A soldier stands in the plate, not in a box on it.** A light behind the head gives dark armor an outline, and light and shoulders both run out into the plate before the words begin (`--soft`). Portraits had a window with a black edge for a day, and a fresh look called it a crate: a box in a box in a box. (A live, blurred picture of the battle behind the head was tried and dropped: the head fills the picture, so only smudges are left beside it, and it has to be read back from the graphics card ten times a second.) Only where the words lie on the picture, with three kinds or more, does it fill its slab.

| Selected | Shown |
| --- | --- |
| An army | One slab per kind: picture, number, and below them the health of all together once somebody is hurt, at the same distance from both sides as the lines in the tabs. (It lay on the last pixels of the screen until 2026-12-25, where nobody looks.) From three kinds on **every kind has its own place**, Troopers first, Snipers fourth, so the others stay where they are when a kind falls. A place without soldiers keeps its sign, cut into the dark slab like the signs of the tiles. With two kinds there is room for **one mark per soldier** as well. A star counts the elite ones, and stands alone when all of them are. |
| One kind | Picture, number and one mark per soldier in the shape of its floor symbol. The healthiest come first. A mark empties as its soldier gets hurt and turns yellow, then red, so only what needs attention has color. All marks have the same size, so more marks always means more soldiers. **A squad that needs a second row is one line** of small steel plates instead, one for each soldier, from 21 soldiers on (`needsLine`): 47 tiny helmets were a wall of dots, and nobody counts them, because the number stands above. A plate is as full as its soldier has health, so the line falls off like a slope. (Until 2026-12-26 the plates were half as high and always full.) All gaps between the plates are the same, and what does not divide evenly makes some cells one pixel wider. The line is as wide as the numbers below it, whatever the size of the squad, so its colors are shares: a third of it yellow and red means that a third needs rest. Below that its numbers, and at the upper right what it is good and weak against, **in words**, because the signs only mean something to somebody who has learned them. In the smallest windows the signs stand there instead. Both lists say **who wins**, with as many soldiers and the same upgrades on both sides (`matchups` in `strength.ts`, worked out from the unit stats), and resting the mouse on them gives the number: "10 Brutes fight like 14 Troopers or 18 Raiders". So every kind beats those from the rings farther out. Until 2026-12-25 they said who does extra damage, which is not the same: the panel did not name Brutes among those that beat Troopers, and a minute later the report on a lost fight did. |
| One soldier | Health, what it is doing in one or two words, and its kills with its rank once there is something to tell. |
| A Builder | At the other end a picture of **what it builds, is on its way to build, or repairs**, and its name with the seconds that are left. It gets its color from the ground up as the work goes on, like the building on the board, with a soft edge. (A bright line there looked like the mark of something selected.) Without a job its own numbers stand there, and what it can repair. |
| A bunker | Health, the kills of the soldiers inside, what it makes with a line that fills until the next one is ready, how many are inside, and its seats: a dark shape is a free one. |
| Another building | What it is good for, now that it stands ("Makes room for more soldiers"), and its numbers. |
| The upgrades (tab 4) | What all levels together add to the soldiers and to the base (`sums.ts`). The one under the mouse shows in green what it adds after the next level. |
| Somebody else's | A click on an enemy's or the partner's soldier or building ([controls.md](../design/controls.md#looking-at-somebody-elses)). The line below the name begins with whose it is, in the color of that player ("Aqua, your partner"), and a thin quiet edge runs around the panel, so nobody takes it for their own. (Until 2026-12-26 the player stood behind the name, where there was no room beside what it is weak against, and the edge was so bright that it looked like an alarm.) What an enemy is told to do is a secret, so in its place comes one line that says what the soldier means for the player (`sumUp` in `strength.ts`): "10 of them fight like 13 of your Troopers". A partner's soldiers say what they do, and in a replay everybody's. The upgrades of both sides are in that number. How often it is right: [balance-testing.md](../design/balance-testing.md#what-the-interface-says-about-strength). An enemy building has its reward among its numbers. |
| Several buildings | Their pictures and what tells them apart: **Brute** bunker, with the word that is the same for all small and gray, like in the tabs, and how many seconds are left while they are built. ("Brutes, 31,588 / 50,000" read like the health of soldiers.) One alone and the messages call it the same (`called` in `doing.ts`): "Your Raider bunker is under attack" says where to look. Where it gets narrow, that word goes first. Two have room for more than a picture: their health in ten plates like those of the soldiers, which runs out from the right like the bar on the battlefield and is quieter as long as nothing is missing (`drawTenths`), and the seats of a bunker below it. ("50,000 / 50,000" stood there until 2026-12-26, with nothing below it. The number is there when one of them is picked.) More of them show health once they are hurt, and a star for an elite one. One below each tab, then two rows of them, then two below each tab (`GRIDS`), soon with only picture and health. Places that are left stay empty and dark, so the block has no hole. |

- **Few words, and the rest in the card at the mouse.** The slab says "Attacking" and "Makes Troopers", and the card says what that means: "Fights everything on the way", "One Trooper every 2 seconds, because it stands on the outer ring" (`doing.ts`). A number is the total, and its card says how much of it upgrades added. Before, a green "+3" stood behind every other number, and one soldier came with a sentence of help.
- **Kills and rank** stand behind the name, for enemies too, and only from the first kill on. Ranks are in `src/ui/ranks.ts` and change nothing in a fight. A sentry turret and a bunker show kills without a rank.
- Every picture is a button. With several kinds or buildings a click keeps only that one, and with only one it shows where they are. The card at the mouse says which.
- It is only rebuilt when it has to show something else. Numbers, health and marks change in place, so a click never lands on an element that was just replaced. Kinds carry `data-type`, buildings `data-struct`.
- A number that only upgrades bring, such as healing, is not there at zero.
- A building under construction is dark from the top down to how far it has come, wherever its picture shows, and the line of its health is blue and shows the same. Its health grows with it, so that has no warning color. The same was tried for the health of soldiers, with the picture as the gauge instead of a bar (idea of a critic, 2026-12-25), and dropped: after ten seconds of a fight every helmet is dark gray with a line through its face, and a dark picture looks like something that cannot be used.
- The kind comes first, and whose it is in the line below.
- Every block looks at its own width (container queries): where there is no room beside the picture, name and number go on top of it. The picture, the number of soldiers and a health bar always stay.

## Command card

What the buttons do is in `src/ui/card.ts`, how they look in `src/ui/buttons.ts` with `buttons.css`. Five by three squares at fixed places, like the original: no title, and **nothing at all where there is no order**, only the [steel](#steel) around the keys that are there. The seam between two buttons belongs to them, and where there is neither a key nor steel a click reaches the battlefield. **The symbol leads**: it is as large as the key allows, and the letter, the name and the price around it are small. (Until 2026-12-25 the orders were words with small pictures.) A picture has the upper part to itself and fades out before the name, and name and price stand clear of each other below it.

| Shown | Means |
| --- | --- |
| **A light key with bright words** | You can do it now (`.able`). In the middle of a fight this is the question a player has, so the whole key answers it, down to its letter and its price. (Until 2026-12-25 a price you could pay was darker than one you could not.) |
| **A dark key in its colors that fills up** | It only costs too much (`.poor`). The light of a key you can press rises in it from below as the minerals come in (`--saved`, the share of the price you have), and when it is full the key is lit. The light has no edge, it fades out upward: an edge went through the name like a word crossed out. |
| A small number in your color | The level it has. |
| **A dark, gray key** | Not now, for another reason, such as nobody inside to unload. A press or the tooltip says why. |
| A lock, and a word instead of the price | Something else has to be there first: "elite" is an elite bunker, "2 bunkers", "Howitzer". A price says nothing while minerals are not what is missing; it is in the tooltip. (The lock used to lie on the picture, and nobody knew why the order was gray.) |
| A flat key with a check mark | Done, for the whole match (`.done`). |
| A light that runs around it once | There is enough money for it from this moment on. |
| A picture | What the button builds or sends, in your color: buildings, the Howitzer, the second Builder and the nuke. An upgrade shows the icon of what it does. |
| A dark part that runs off clockwise, and seconds | The next turret or nuke is on its way. |
| Two arrows in your color | It repeats by itself. Right-click switches that on and off. |
| An inlaid line in your color | The order waits for a click on its target. |

- An order that cannot apply is not shown: Reopen is only there for a retired bunker, Elite only while there is one left to improve, Surge only once it is bought, and a bunker under construction has only its rally point and Cancel.
- The upgrades fill all fifteen squares, so the two buttons that only they have (a nuke, the expert rules) stand above them on the right. The fifteen never move.
- Where no order of a row has a price or a note, sign and name stand in the middle of their keys.
- Somebody who leads two armies gets a switch on top of the upgrades, with a slab for each army in its color.
- The buttons keep their elements for the whole match and change in place.
- **Tooltips** (`src/ui/tooltip.ts`): name, key, price, what it does, and in yellow why it cannot be used. A box with `data-tips` shows them above itself and as wide, so they never cover the other buttons. The first one waits a moment, so a passing mouse does not set it off. What comes up under a mouse that rests, such as the console after "Take command", is explained once the mouse moves.

## Minimap

`src/render/minimap.ts`, one drawing for both renderers. Its numbers are in `S` at the top. It is a small copy of the real arena: the same light from the upper left on every tile, the thin frame around the four tiles in the middle, and corners with a cut edge, thin lines and the sign of the upgrades. Whoever knows one finds their way on the other. It answers four questions at a glance, and a fifth when it is asked:

| Question | Answer |
| --- | --- |
| Who holds what? | The tile of a bunker takes its owner's color with a line around it, like the lit frame on the board, and a roof with a light and a dark side. Paler means it was seen earlier, not now. Only the edge of a roof means it is under construction. The lines in the four corners have the color of the team that started there and go gray when that team is out. The star in the middle has the color of whoever holds the watchtower, and it lies on top of everything, because most big fights are around it. The tower's roof carries the same star (`STAR` in `src/render/symbols.ts`). |
| Where are the armies? | Small round dots with a thin dark edge around the whole group, your own on top. They are small enough that a fight stays a crowd and does not become a blot. Soldiers flash white when they are hit, so a fight sparkles. (A lighter shade of their own color looked like the partner's soldiers.) |
| Where am I looking? | A thin white frame. It never leaves the picture. |
| Where am I needed? | The tile of a bunker of your side turns red and pulses while it is under fire. Rings close in on the spot of an alert, in one red that no player has (`DANGER`). They begin no wider than there is room, because a ring that is cut at the edge of the map looks like a mistake (`closeIn`). When a tip speaks of enemy bunkers, these light up themselves, with their tile and in their own color, as if somebody had seen them, and keep a part of that light until the tip goes (`S.flash`). They used to go out completely between two flashes. What the alert says: [Messages](#messages). |
| Which tile makes what? | Only while a new bunker is looking for its place: every tile without one shows the sign of the soldiers it would make (`S.symbol`). They come and go in 0.2 seconds. |

- The tiles are plain, and the steps between the four rings are wider than on the board, because fog and the small size swallow half of them. Until 2026-12-26 every tile had its sign all the time, faintly. A fresh critic called the map smudged, and pictures of the same five moments in five looks showed why: sixty faint signs lie under the armies, and the choice of a tile is the only moment that needs them.
- The lines and signs in the corners are half as strong as a bunker's tile, so that the bunkers stand out.
- The players' colors are calmer than on the board (`S.player`) and a little lighter, so that the two closest ones are not harder to tell apart than before (measured in OKLab: 11.3 instead of 10.8, for red-green blind eyes 3.7 instead of 3.5).
- Bunkers are drawn above the soldiers, because they decide who wins. Fog lies on the ground only: buildings and soldiers are drawn above it.
- A rally point shows while its bunker is selected, like on the board.
- Everything sits on whole pixels, so it is sharp at any interface size.
- Never draw from a canvas and then change it in the same go. Safari's engine may copy it only later: every tile had the Snipers' sign there until each sign got a canvas of its own.
- Crystals are on it as small diamonds in their own color, only where your side sees the ground right now (Noah, 2026-12-25). It is unknown whether the original shows them there.
- No eyeball in the middle (Noah, 2026-12-25: "The middle shouldn't be an eyeball, it should be something stylized").

## Files

| What | Where |
| --- | --- |
| Colors, slabs, plates, console, screens | `src/style.css` (variables at the top) |
| The steel around the console | `src/ui/steel.ts` |
| Mouse pointer | `src/ui/pointer.ts` |
| Main menu | `src/menu/menu.css`, see [menus.md](../design/menus.md) |
| Tutorial panel | `src/tutorial/tutorial.css` |
| Selection panel | `src/ui/selection.ts`, `src/ui/selection.css`. What somebody is doing: `src/ui/doing.ts`, marks: `src/ui/roster.ts`, upgrades: `src/ui/sums.ts`, enemies: `src/ui/strength.ts` |
| Tabs | `src/ui/tabs.ts`, `src/ui/tabs.css` |
| Command card | `src/ui/card.ts`, `src/ui/buttons.ts`, `src/ui/buttons.css` |
| Tooltips | `src/ui/tooltip.ts` |
| Messages, answers and help with an order | `src/ui/news.ts`, `src/ui/news.css` |
| Chat of an online match | `src/ui/chat.ts`, `src/ui/chat.css` |
| Icons | `src/ui/icons.ts`, as steel `src/ui/steelSigns.ts` and `art/forge/signs/signs.py` |
| Scoreboard | `src/ui/scoreboard.ts` and `scoreboard.css` |
| Signals and everything about the partner, watching on | `src/team/` |
| Bar and table of a replay | `src/replay/bar.ts` and `replay.css`, see [replays.md](../design/replays.md) |
| Minimap picture | `src/render/minimap.ts` |

## Tabs

`src/ui/tabs.ts` with `tabs.css`. One tab per group, all equally wide, and what it says stands on one line that reads like a sentence: its key, its icon, *33 Army*, *1 Bunker*, *Idle Builder*.

**The open tab is the tongue of the panel below it**: the same plate, no seam in between, and a line in the player's color on its upper edge. The others are dark and step back. (It used to be a button with a frame in the player's color, above a panel that seemed to have nothing to do with it.) The rest only shows when the player needs it:

| Sign | Meaning |
| --- | --- |
| A line below the words, pale, yellow or red | The group is hurt: average health of the army, or a piece of the line for each bunker, in the same order as below when the tab is open (`inOrder`): those under construction last, like the `+1` in the words above. All pieces have the same tone, so a shorter one is a hurt one: full ones were darker for a day, and the hurt one looked like the best of them. A blue piece is one under construction |
| A line in the player's color, and `23s` | How far the Builder is with what it builds, and how long that still takes. Seconds help more than a percentage: they tell whether it is worth waiting for |
| `+1` | A bunker under construction |
| "Idle" | The Builder waits for a job. It turns yellow when there is money for a bunker (`worthBuilding`): it waits most of the match, and a sign that is always on is not a sign |
| "Busy" | It walks or repairs. A tab always says how it is doing in the same place, so its name never jumps |
| `5s` | The Builder died, and a new one comes in that many seconds |
| The whole tab is red | A bunker is under fire **where the player is not looking** (`GroupTabs.calls`). Losing it can lose the match. Pressing its key twice shows the place |
| It glows red from its upper edge, half of the tab | Soldiers are **dying** where the player is not looking: 15% of the group and at least three have fallen within ten seconds, and most of the fight goes on outside the picture (`losses.ts`). It ends when the player looks there, or three seconds after the fight. Until 2026-12-25 three soldiers under fire were enough, so it was red next to a health line of 92%, and nobody believes a warning that is nearly always there. A red line alone was tried too, and nobody saw it. An open tab keeps its line in the player's color. **[Measured]** nine minutes of three matches of computer players, as if nobody ever looked: red for 15% of the time instead of 26%, nine times in ten minutes instead of 38. All 14 fights that cost 40% of the army or more were called, with about 60% of that loss still to come |

- The groups the player makes on 6 to 0 have smaller tabs in a row above, with the same signs, and only while somebody is in them. Each key keeps its place in that row, so the others stay put when one goes away. What they do: [controls.md](../design/controls.md#groups-and-jumping).
- A tab keeps its width and its elements for the whole match, so nothing moves under the mouse. Only the first Howitzer changes it, because it brings a fifth tab.
- The tabs never reach the orders: `--u` gets smaller first, then a tab drops its icon (under 146 pixels), under 118 it shows the icon again and drops the name, which the tooltip keeps, and with five tabs in the smallest window it drops the `+1` too.

## Checking a change

`HUD=1 node tools/arena-shot.cjs http://localhost:5199 out start pause help end lost army builder bunkercard upgrades`, with `MODE=teams` for four pairs and `W=1280 H=720` for a small window. Look at it in Firefox and in Safari's engine too: `tools/other-browsers.mjs` opens both. And look at it at several sizes, because the HUD is scaled: 1366 by 768 (0.85), 1600 by 900 (1), 2560 by 1440 (1.25) and the smallest one, 816 by 600. The full screens tighten below 880 pixels of height and again below 700, so that the main button stays in view.
