# Menus

Everything around a match: the main menu, choosing a match, the opening of a match, the menu during it, and the end screen. How they look: [../visuals/hud.md](../visuals/hud.md). What a new player should see first: [onboarding.md](onboarding.md).

## The frame

`Menu` (`src/menu/menu.ts`) is a top bar with one tab per page and the page below it. The bar holds the logo, the tabs, the player's corner and the settings. Pages that have no tab, or were opened over a match, get a Back button and their title instead.

Rules:

- **One big button.** Someone who has never played sees one choice, the tutorial, with a quiet way around it. Everyone else sees Play, with last time's choices already made.
- **Three keys are enough.** Enter presses the big button, here and on the results of a match, whatever was clicked before it. Esc goes one page back, and on the first page it opens the settings, as it opens the menu of a match. The arrow keys go through a row of choices (`src/ui/choice.ts`; it works for every `radiogroup`).
- **A page is one subject**, and its tab is a word or two. Add a tab only for something players come back to often; everything else opens from a page.
- The menu is part of the scaled HUD: use `cqw`, `cqh` and `@container hud`, not `vw`, `vh` and `@media`. Check 1366x600, where a laptop's browser bars leave little height.

## What is behind the menu

Not a picture but the game itself: the player's camp (`Camp` in `src/menu/stage.ts`), a small world of its own that nobody plays on, drawn by the normal view with the normal models, light and skins.

- It shows what the game is about without words: your soldiers, your bunker sending out a new one every few seconds, and the partner next door. New unit types or skins belong in it. Around the board stands the background that the player chose ([../visuals/backgrounds.md](../visuals/backgrounds.md)).
- The squad stands in the part of the window that the menu leaves free, at any window size. A page about the background puts the class `scene-part` on the part of the window it leaves free: the camera steps back there, and `Stage.drag` moves it around the squad. The camera wanders a little and follows the mouse a little. With "Screen shake" off, which people get whose system asks for less motion, it stands still.
- Until the models have loaded there is a plain dark background. The 2D view shows the same board from above, dimmed.
- A page comes up in 0.2 seconds, and another scene behind it brightens in 0.5. `redraw()` shows the page again without that, so use it for changes on the page itself.
- A page can bring its own scene with `stage`, see below. A scene is a `World` and an `update` that lets time pass and aims the camera with `Camera.shot` (eye, target, opening angle and where in the window the target is). Set `cam.zoom` to about 60 for the best models, and empty `world.events` after each step, or they pile up. The scene is not asked for when the menu lies over a match.

## Add a page

Make a file that registers itself, and import it in `src/menu/list.ts`:

```ts
import { addPage } from '../menu/pages';

addPage({
  id: 'profile', title: 'Profile',
  tab: 30, // place in the top bar; leave it out for a page that only opens from another one
  news: () => false, // optional: true puts a mark on the tab
  stage: ({ game }) => new Turntable(game), // optional: what is behind the page instead of the camp
  mount(host, { game, menu, arg }) {
    host.innerHTML = '<div class="page-col"><section class="plate"><h3>...</h3></section></div>';
    return () => {}; // optional: clean up
  },
});
```

- `menu.open(id, arg)` opens a page on top of the current one, or over a match or its end screen. `menu.back()` returns there.
- `menu.refresh()` draws the marks on the tabs and the player's corner again. `menu.redraw()` builds the open page again.
- `menu.layer((host, close) => cleanup)` covers everything with something that draws itself. Esc closes it.
- The page scrolls when it is taller than the window. `.page-col` is a centered column, `.plate` a panel. Keep other styles in a file of your own.

## Add a part to a screen

`addPart(spot, order, (host, place) => cleanup)`, low orders first:

| Spot | Where |
| --- | --- |
| `player` | The button at the top right of every page. It opens the page `profile`. About 48 pixels high |
| `home` | Beside the choices on the Play page, for people who have played a match or the tutorial. 320 pixels wide |
| `end` | The results of a match, below the player's own numbers. About 300 pixels wide and 130 high, 250 wide in a narrow window. `place` also has `over` and `won` |
| `honors` | The results of a match, the row below the soldiers: what it has earned. The part itself gets the class that says where it stands: `end-medals` on the left, `end-way` from the middle on, `end-pick` on the right. `place` as above |
| `tutorial` | The last card of the tutorial, in the same place as `honors` |

The results can show twice in one match: when the player's team is out (`over: false`) and when the match is decided (`over: true`). Anything that counts a match must count it once.

## The loading screen

The first thing anybody sees of the game: the arena from above in the dark, and light that runs over its tiles from the rim to the center, again and again. Its markup and style are in `play.html`, so it shows before any script; `src/ui/loading.ts` takes over from there. It covers the start of the game, and later a match that has no opening (the tutorial, an online match somebody comes back to) until its models are here. (Until 2026-12-27 it was 64 small gray squares, the one screen of the game that showed nothing of it.)

- **It is the real arena**, at the place where the opening of a match shows it: `src/ui/arena.webp`, 96 KB, made by `node tools/loading-picture.cjs <url>`. Run that again when the look of the board or of the bunkers has changed. The tiles lie in the picture where the script says. The rim runs across the four in the corners, so their covers are cut there and it stays one closed ring in the dark.
- **Light means progress.** While a match waits, every tile that is lit stays lit, ring after ring, and the last ones are the four in the center. If something goes wrong all of them are dark, and the words and the button stand in the middle.
- **Only opacity and transforms move.** Reading the game's code keeps the browser busy for up to a second or more, and everything else stands still in that time. That is why each tile has a dark cover that fades, and why a few lines of script there make the name glide over from the landing page by moving and scaling alone.
- Both fonts of this screen are loaded with the page (`preload`), or the name would show in another one first.
- For a look at it on a slow line, build the game and let the browser's tools slow the network down to 10 Mbit/s.

## The opening of a match

`Intro` (`src/menu/intro.ts`). A match begins with the whole arena from above and everybody beside their corner. Then the camera goes down to the player's own bunker, and the match screen comes in when it is nearly there (`HUD_AT`). The first tip waits until it has arrived. (Until 2026-12-27 both came at once: on a slow machine the console and a tip lay on the player's own corner while the whole arena was still in the picture, and a test player liked the arena and missed their bunker in it.)

- **It answers what a new player asks first**: where am I, who is with me, where are the others, and what do I have to do. Until somebody has finished three matches the goal itself is the title, DESTROY EVERY ENEMY BUNKER, and the sentence below it says who is with whom: "You and Aqua against three other teams". After that the title is the mode and the sentence names the opponents. The match screen itself does not repeat it.
- **The light comes corner by corner.** The arena is dark at first. The player's own corner is lit with their plate, then those of the others in turn, clockwise (`LIGHT` in intro.ts). In the first three matches every enemy bunker is marked as its corner lights up, with the red corners that the target of an attack has in the match, so the title and the board say the same: destroy these. Until 2026-12-27 all plates came at once over an evenly lit board, and a fresh critic found that the title spoke of bunkers which were small dots on it, while the eye stayed on four helmets.
- **Whose is whose is said once more at the end of the way down**: after a first opening "Your bunker" and "Aqua's bunker" stand above the two for five seconds (`NAMED`), beside a first tip that begins with "Your bunker". Both are blue ones, and the console has no room for such a thing.
- **It is the first half of a pair.** A match ends with VICTORY across the window, a line to each side of it and "Every enemy bunker is destroyed" below, and with the player's soldiers on steel. It begins the same way: the word and the sentence are the same part (`src/menu/word.ts`), and every team is a plate of steel beside its corner with its soldiers in their colors and skins. All plates are equal and level with the edge of the arena, so the four of them stand in one frame, and the player's own has the line of an open tab. (It was a sixth larger for a day, and its edges, which did not meet those of the plate above it, looked like a mistake.) Until 2026-12-26 there were small names on black at the sides and a dark bar across the middle of the arena, where the watchtower stands.
- **Two who belong together stand together**, like the player and their partner at the end of a match: one in front, in their own team the player themselves, and the other a step behind and a little darker, but not so dark that their color is gone (it was until 2026-12-27). The one in front is a Trooper and the partner a Raider, because two of a kind are one picture twice. **Everybody looks at the arena.** The soldiers are all painted from one side, so those at the right of the arena are seen in a mirror, and then they turn their heads to it. Only the number on the helmet is turned round once more, so that everybody can read it (`readable` in `src/ui/decals.ts`). A picture ends at the elbows, so the one in front is wider than the plate. (When its edge faded out instead, one saw the partner through a shoulder of steel.) In a low window the plates get smaller, and in a narrow one the two move closer together (`PLATE` in intro.ts). Until 2026-12-27 they stood side by side like passport photos, eight times the same head from the same side, and a fresh critic saw those at the right look out of the picture. A person has their own picture beside their name (in the corner it sat on the antenna of the helmet like a signpost); a computer player's picture is the soldier, who is there already.
- **The big words have letters of our own** (`src/menu/letters.ts`): strokes of one thickness, and every corner that other letters round is cut at 45 degrees, like the slabs of the console and the roofs of the bunkers. All capitals and digits are there, each as the lines along the middle of its strokes, so a new one is one line of code. (Until 2026-12-27 they were Orbitron, which every other science fiction game has too, and a fresh critic saw a V without a ridge, because the light fell along its slanted strokes.) A title with any other character stays in Orbitron.
- **They are cut from steel** (`cutWord` in `src/menu/cut.ts`): every stroke has a ridge along its middle and the light from the left and above, like the signs on the order keys. They are brushed along their strokes like the console, the ridge is polished, and the light runs out along the words. Small ones have less of all that, or they are only busy (`CUT.large`). **After a defeat the same letters are battered**: darker, with soot, chipped edges and the marks of blows, like the soldiers below them. It is worked out once per title, in the size it is shown in. **[Measured]** 50 to 95 ms on a slow machine without a graphics card. The plain letters stay in the page for whoever has it read out.
- The word has room above the arena and the plates beside it, so nothing covers the arena (`ROOM` in intro.ts). It comes a little closer while it shows.
- **It is the loading screen.** The arena is there at once, and the lines beside the word grow while the models arrive. After 10 seconds a button offers to start with simple shapes.
- **It never holds anybody up.** Any key or click ends it. By itself it takes 2.4 seconds, or 4.5 in the first matches, and 1.2 for the way down. Hotkeys count already on the way down.
- A match against the computer waits for it. An online match waits only until everyone has loaded.
- There is no fog while it shows, because where everybody starts is known anyway. The fog closes in softly at the end of the way down, and all first bunkers stay on the map ([arena.md](../visuals/arena.md#fog-of-war)).
- With "Screen shake" off the camera does not travel: it is there at once.
- The tutorial, links with `?autostart`, and coming back into an online match skip it. Only there the board from `play.html` covers the wait for the models (`src/ui/loading.ts`).

## The menu during a match

`MatchMenu` (`src/menu/match.ts`). Noah, 2026-12-25: "we should aim for invisible UI, as in create an esc settings menu rather than cluttering the screen/hud." So the match screen has no buttons for it.

- **Esc cancels first.** It closes what is open or drops an order that waits for its target. Only when there is nothing of that kind does it open the menu. Some browsers keep Esc for themselves in fullscreen, so leaving fullscreen does the same.
- **It pauses the match**, except online, where nobody can stop the clock for everyone else: there it is called "Menu", says that the match keeps running, and hides less of it.
- In it: settings, the controls (also on F1), starting over, leaving, sound and fullscreen. Every one of them leads back to it.
- **What is done with a partner now and then is here too**, not on the match screen: sending 250 minerals, from 8:00 on as in the original (Noah, 2026-12-25: "Remove the send from the leaderboard"), and online sharing control. The row for minerals says what both have, changes with the click even while the match is paused, and stays in its place, greyed out, when there is too little to send.
- Leaving or starting over asks first after a minute of play, and always online.
- A tip in the first match says that Esc opens it.
- **It is a part of the console**, in the same [steel](../visuals/hud.md#steel) and with the same signs, and so is what it opens. Until 2026-12-26 it was a flat gray box with thin line drawings, which looked like a window of another program in front of the match. What ends the match has a red sign in the question before it, and only there.
- **It stands in the middle of what the console leaves free**, so it does not cut through the console. What can be on or off says which at its right edge.
- **It goes as softly as it comes**, and so does what it opens. The match has the mouse and the keys back at once, while the menu can still be seen for a moment. Rules: [hud.md](../visuals/hud.md#motion).

## The end of a match

`EndScreen` (`src/menu/end.ts`), in two steps:

1. **The finale.** The camera goes to the place where the last bunker falls, and the result stands above it for 3.6 seconds. **It leaves room for those who did it**: from the wreck it goes half the way to the soldiers around it, but never so far that the wreck is no longer near the middle (`CAMERA.aside`). They were cut off at the edge of the window before. **The word has a dark place of its own**, which moves with it, because the winners often stand right behind it, and on a crowd the letters are hard to read and look untidy. Before, a card covered that explosion in the moment it happened, which hid the best picture of the match. Any key or click leads on, but not in the first 0.9 seconds: those clicks were meant for the fight.
2. **The results** frame that place instead of covering it. The word gets smaller and stays above it, and below it a console comes up, in the [steel](../visuals/hud.md#steel) of the match:
   - **In the middle, higher than the rest,** the kind of soldier that did the most for the player (`mainSoldier`), with their partner's behind it. If that is the same kind, the partner is the one that comes next, or a Raider as in the opening if they had no other: two Troopers in the same pose looked like one picture twice. They breathe and look around, like those in the unit display, and **nothing stands in front of them**. Their pictures end at the elbows, so the front one is always as wide as the plate. A sharp screen gets them [twice as large](../visuals/forge-units.md#portraits), here and in the opening.
   - **On the left** the player's four numbers, with equal gaps between them, and how the armies grew. The words below them are short enough for that ("lost"), and the mouse gets the longer ones. What they did comes first: kills, destroyed, lost. ("2 buildings" was read as two that they had built.) After a defeat one thing to try next time stands there instead of the graph, in 105 letters or fewer: a loss is the moment when somebody wants to know what to do, not to read. After a win, too, as long as there is something that the player has never done, and with a picture of it ([onboarding.md](onboarding.md)).
   - **On the right** everybody in the order they finished, with one score each, like the scores during the match. Here the column has its name, because now there is time to ask what these numbers are. Two of a team stand close together, and what is the same for both (their place, and mostly when they were out) is said once, between them. The player's own score is white, the others are a step darker.
   - **Below all three, in a row of its own, what the match has earned, in line with the three parts above it**: on the left the medals, the best one with its name and two more that show theirs to the mouse; in the middle, below the soldiers, the way to the next level; on the right what there is to pick up, a new picture and the crates that wait. A match that earned nothing has no such row. (Until later on 2026-12-26 all of it stood at the feet of the two soldiers, on top of them, with a level bar of 54 pixels. Then it was one line of up to eight things in the middle of the row, and none of them stood below anything: a fresh critic called it too much, 2026-12-27.)
   - In the small graph the player's own army is a thick line, and the others are thin and pale behind it. Four lines of the same strength in so little room were a tangle. The large graph under "Match details" has all of them.
   - **Nothing here is smaller than 16 px.** The 14 px of the match are for what a player only glances at in a fight. Here the fight is over and there is time to read, so its small words are as large as the others and only paler, and "Out at 13:02" is a step lighter than it was (at least 5.6 to 1 on its plate, was 4).

Everything else about the match is one click away under "Match details", with the kills and losses of all players. Until 2026-12-26 the results were a gray drawer on the left with a table of 32 numbers, and the place where it was decided had what was left of the window.

- **The clock and all numbers are those of the moment when it was decided** (`final`). The match goes on behind the finale and pays everybody, so the results said 10:47 and 5330 minerals where "Match details" says 10:42 and 5325.
- **The buttons are one row on the lower edge**: the big one in the middle below the soldiers ("Play again"), what leads away on its left, what else there is to do on its right. After a win the next level is offered ("Play on Normal"; it was "Try Hard" on the way to Hard, which is what people call somebody who takes a game too seriously). Clicks do nothing in the first 0.4 seconds.
- **The arena is only a picture now**: no health bars, no circles, no arcs at the feet of elite soldiers, no rising numbers (`Game.scenic`).
- **After a defeat it is the same picture with the light turned down**, not a red one.
- It fits every window down to 960 by 560 HUD pixels. A low one shows less of the soldiers, a narrow one leaves out who destroyed the last bunker.
- When the player's team is out while others still fight, the same comes up with "Keep watching". When the rest is decided later, the results come back without a second finale.
- A player whose partner fights on gets no end screen but the panel in `src/team/watch.ts`; leaving from there shows the results as they are.
- The whole map is revealed as soon as the match is decided.
- **The tutorial ends the same way**, so the first victory of a new player looks like one, and they know the screen when their first match ends. In the place of the results stand the first medal and the first crate, the six keys to remember, and what is different in a real match (`showCard`, filled by `lastCard` in `src/tutorial/ui.ts`).

`node tools/end-e2e.cjs http://localhost:5199/ [folder for screenshots]` ends matches in every way.

## The settings

[settings.md](settings.md) has the guide. Over the main menu they leave the top bar in place (`Menu.aside`), so a tab or a second click on their button leads out of them again.

## The picture of the controls

`mountControls` (`src/menu/controls.ts`) draws the player's own keyboard and mouse, with their own hotkeys, on the "How to play" page and on F1 during a match. It took the place of a list of thirty lines that nobody could take in.

- **What is selected decides what the keys do**, in the game and in the picture: soldiers, bunkers, the Builder or the upgrades, one at a time. During a match it starts with what the player has selected.
- **A key looks like the button it presses.** The orders of what is selected are light steel with the sign and the word of their button in the match, so whoever has seen one finds the other. Keys that always work are darker and have only words, and the rest is dark. In a low window the keys get lower until everything fits. *Base armor* and *Base repair* are as long as a word on a key can be, and they decide how large all of them are.
- **It shows whole keys with the board between them**, because keys without gaps looked like a table. The mouse is light where a finger presses and dark where the hand lies, and a line leads from each of its three parts to what it does.
- During a match nothing of the HUD is behind it: its lower half stood across the console, and what was left of that looked like a part of the picture. Online the news stays.
- **It can be tried.** A pressed key lights up in the picture and does nothing else, and 1 to 4 show the same as in a match.
- Everything comes from `ACTIONS` in `src/settings/keys.ts`, so a new order is in the picture by itself. Give it a `short` name when its label is longer than two short words, the same word as on its button. What needs a key and the mouse together is in `MORE` in `controls.ts`: keep that list at six, and only put there what is true whatever is selected. What the mouse buttons do with a selection is in `LAYERS`, and must not say something else.
- The letters lie where they are on the player's keyboard (`src/settings/layout.ts`). Chrome and Edge can say so. Other browsers start with a US keyboard and learn from the keys that are pressed, which covers German and French keyboards in unit tests. An order on a key that the picture does not have is listed below it.

## Checking a change

`node tools/menu-e2e.cjs http://localhost:5199/ [folder for screenshots]` walks through the menus in a real browser, with `W=1366 H=600` for a small window and `RENDERER=three` for the normal look.
