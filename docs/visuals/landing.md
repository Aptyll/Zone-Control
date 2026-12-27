# Landing page

What a visitor sees first, at https://aptyll.github.io/Zone-Control/. Built 2026-12-25. The game is one click behind it, at `/play`.

## Its job

One stranger, one question: "what is this, and do I want to try it?" The first screen answers with the whole game in 13 seconds: your soldiers run at a red wall in front of a burning bunker, your nuke lands on it, the camera rises to where a player sees the board from, a second red wave falls, the mouse sends everyone on, and the bunker blows up. Beside it stands how to win, what is special about this game, and one button. Someone new goes straight into the guided match. Someone who has played before sees their own picture, name and level, and the button opens the menu. A phone cannot run the game well, so there the button sends the link to a computer.

## What stands where

1. **Opening**: name, how to win, what no other game has (free soldiers, better ones near the center, a nuke for everyone), one button, that it costs nothing, how long the first match takes, what it needs. Most visitors see nothing but this screen, so what is special has to stand here and not only further down. The second choice is only a line of text, so that one button stands out. The screen is a little shorter than the window, so the next headline shows. On a phone the picture gives way, so that all the words and the button are on the first screen, however short it is.
2. **How a match goes**: five scenes from one real match, on the whole screen of a player: the first soldiers, an order, a fight, a new bunker, and the last enemy bunker with the word Victory and the results. This is the only part that teaches, so it shows the mouse, and a thin frame around the minerals while they climb. The quiet beginning is short: 4 seconds for the bunker, 5 for the order. The line above it says who the two blues are. The film gets all the room there is, because the words on that screen should be readable: beside it, only the step it shows is told in full. On a phone it runs to both edges. A line along the edge of the caption shows how much of its scene is left.
3. **The four soldiers**, all through the same lens, so that a Brute looks as much bigger as it is. Beside the headline lies the real board from above. All its tiles carry the signs that are on the floor in a match, with the tower's star in the middle, and it lights one ring after the other, or the ring of the soldier under the mouse. The same sign stands in the corner of each soldier, so whoever starts a match knows what the floor says.
4. **The nuke**. It goes off when you press the button, or by itself when you get there. The button stays until the smoke is gone. Then "Launch again" takes its place, and the button that opens the game comes to the right of it, so that nobody presses that one by accident.
5. **What kills buy**: six pictures with prices. The two bunkers show the same soldiers, because the tile decides who comes out, not the bunker.
6. **Skins and backgrounds**: seven skins that look clearly different, one for each background that can be earned. Four soldiers change armor, and the place behind them, by themselves until the visitor picks one. A button shows the shield of a Brute, where patterns are easiest to tell apart. The words stand in the sky at the left and the choices at the bottom, so the soldiers and the place stay free. An upright window gets a picture of its own, in which the four stand closer together, with the words above it.
7. **Modes**: both starts as they look in the game, with "You" and "Partner" over the bunkers. A press opens the game's own chooser with that mode picked. This is the one place that says who plays everyone else. Then four **questions**.
8. **The end**: an army that waits, and the same button again.

## Rules

1. **Only true things.** No invented reviews, player numbers or awards, and nothing promised that is not live. Names, prices, unit descriptions, skins, and the rings of the board with their signs come from the game when the page is built (`src/landing/facts.ts`, the `%WORDS%` in `index.html`). If you write a sentence about a rule, check it in `src/sim` first. How long a match takes is written by hand in `index.html`, under the questions. It comes from two measurements: 52 whole matches with a computer in the person's seat took 28 real minutes on average ([collection.md](../design/collection.md)), and matches between computer players alone last 38 game minutes, from 26 to over 70, which are 19 to over 50 real ones ([balance-testing.md](../design/balance-testing.md#3-match-pace)). The 3 minutes of the guided match stand there three times.
2. **Only real footage.** Every film is the real simulation drawn by the real renderer. "How a match goes" is one match between eight computer players, in which the blue ones win after 29:48 on the match clock. Everything else is set up like a test scene: who stands where and with how much health is chosen, what happens then is up to the simulation.
3. **Low cameras sell, the player's screen explains.** Films may look from where no player can (`crane` in `tools/film/scenes.js`), because that is where the models are at their best. "How a match goes" always shows the screen exactly as a player has it, with the console and the minimap, and says so, so nobody is surprised after the click.
4. **You are blue, and blue is what you can press.** Nothing glows, no bright or neon colors (Noah, 2026-11-28).
5. **One left edge.** Every headline, picture and line of text starts at `--side`. Text never covers a soldier: pictures leave room for it, over their heads or in the left half, where the page makes the hall darker so that no lamp gets into the words. The opening is also moved a little to the right (`.hero .shot` in `style.css`), because its charge starts close to the words.
6. **What must not happen to a film:** a veil over the brightest moment (words get their own dark corner instead), and a still that fades into a film that is already running, which shows everybody twice. Every film starts exactly where its still is and takes its place at once. Only the four soldiers fade, because their stills are from the middle.
7. **One walk to the center.** Every section with words is a tile: a black seam, an inlaid line, and the floor pattern of its ring, a shade lighter each time.
8. **It stays light.** The words and one picture show at once. Every film but the first loads when it comes near.
9. **It works without its script:** words, still pictures and every link. Films wait for someone who asks their system for less motion or less data. A phone that saves its battery (Low Power Mode on an iPhone) starts a film only when somebody taps. The button in the opening then offers to play, and further down a tap on the picture does it.

## Files

| What | Where |
| --- | --- |
| The page | `index.html` (the game is `play.html`) |
| Look, behavior, facts from the config, greeting of a returning player | `src/landing/style.css`, `main.ts`, `facts.ts`, `you.ts` |
| Films and pictures | `src/landing/media/`, made by the tools below from the scenes in `tools/film/scenes.js`. The preview other sites show for the link is `public/share.jpg` |
| Checks | `tests/landing.test.ts`, and `node tools/landing-e2e.cjs <url>` in a real browser |

## Addresses

- `/` with nothing after it is the landing page. With anything after a `?` it goes on to `/play` and takes it along, because the game lived there first: invites (`?match=`), the speed test (`?bench`) and every test switch. Only marks that other sites add to count visits (`utm_...`, `fbclid` and so on) stay. The list is in the first script of `index.html`.
- `/play` is the menu, `/play?choose` skips its welcome and shows the modes (`?choose=ffa` with that one picked), `/play?tutorial` starts the guided match at once. If the computer draws the simple graphics, `?tutorial` opens the menu with the note about that instead.
- Any other address shows `404.html`, which also catches `/Play` and `/play/`. The public address itself is in `src/brand.ts`.
- `play.html` has to stay next to `index.html`, not in a folder of its own: the game loads its art from addresses next to its page.

## Filming again

Most scenes are set up by hand, so any version of the game can film them. All of "How a match goes" comes from one match between computer players (`MATCH` in `tools/film/scenes.js`), and **a change to the rules or the computer players can make another match**. `npx tsx tools/film/scout.ts 12 12` tells in half a minute: as long as its last line says that player 7 lost a bunker at 113,188 after 29:48, with 158 blue soldiers near, it is still the same match, and the seed and the times in `scenes.js` hold. It was filmed last with the match screen of a8e7415 (2026-12-27, after PR 414), and everything else a few hours earlier (PR 406). If only the look changes, everything can be filmed again as it is. After a larger change of the match screen, film this part again, or the page shows a screen that nobody finds in the game.

When it has become another match, find a new one first: `npx tsx tools/film/scout.ts 1 8` plays eight matches to their end and tells who won, which fights paid best, and when the blue players built and which bunkers fell. Three or four of these at once keep the processor busy. The film needs a match that the blue team (team 0) wins, a fight of the first player with many kills in one picture, and a new bunker of theirs that nobody attacks. Of the five matches that were played to their end for this film, blue won four (seeds 11, 12, 13 and 15), and 12 had the best fight and the quietest bunker. What was chosen, and why:

| Scene | From | What makes it work |
| --- | --- | --- |
| `hero` | set up | 28 blue soldiers run at 49 reds, and the nuke lands at 2.2 s. More of both wait where the first camera does not look, so that there is a real fight when it has risen, and the bunker has just enough health left to fall at 11 s. Everything that matters stays in the right half, because words cover the left one |
| `start`, `send` | the match at 0:13 and 0:30 | Fifteen soldiers wait beside the first bunker, with the game's own first tip below. The camera begins close to the bunker, because small people on an empty floor bored the first viewers. Then the mouse selects them and sends them off |
| `clash` | at 5:41 | 34 blue Troopers against a green army, a kill about every half second, and 100 minerals more at the end of the scene |
| `place`, `made` | at 7:15 and 8:16 | The mouse picks the Builder, the order and a tile of the second ring, and the counter drops by the price. A minute later the first Raider walks out. The computer player leaves the blue army alone from 6:56 on, because the mouse gives the orders there |
| `won` | at 29:44 | The last bunker, with both blue armies around it. It falls after 2.7 s, then the game shows its own ending: Victory, the results, medals and crates of a player who has just won a first match |

Three things that only the films have:

- **The mouse** (`hand`) clicks like a player's, so the game answers the same way. The pointer is the game's own, drawn larger, with a small mouse beside it that lights the button.
- **The frame around the minerals** (`mark`) while the fight pays.
- **The change of cameras** in the opening: a player's camera has no perspective, so no single camera can fly from the soldiers to there. The first one comes to rest exactly over the player's picture (`rest`), and then the two are painted over each other for half a second (`then`, `share`). If the first one still moves, everything shows twice. The hall lights the board more blue than a match does, so its light turns into the one of a match on the way up.

A scene with `screen` is filmed in another way than the others: `film.cjs` photographs the page itself, and `scenes.js` holds the page's clock, so that everything of the console that slides, fades or counts takes the same steps as the match. The window is small (1152 by 648) and the interface size is Medium, which makes the console a third larger than a laptop shows it by itself. In a film that is only a part of a page, its words would otherwise look tiny, and so would the game. The list of scores at the top right is closed (`scoreboardOpen`), although it starts open: nobody could read it at that size, and it would lie on the fight. Each of these scenes plays 20 frames before its first one, for the console to come to rest.

Behind every look from low down stands the Lighting Rig (`BACKGROUND` in `scenes.js`), the background that every new player starts with. Noah liked it best with two others, and it is the one that suits an arena. Each skin stands in another place ([backgrounds.md](backgrounds.md)), which lights the soldiers in its own way.

Where the camera stands decides how good the soldiers look. The arena's lamp is in the west, a little to the north. From the south-west (a `yaw` of -30 to -80) the floor is dark and the soldiers are lit. At -50 to -80 a Brute's shield mirrors the lamp and turns white, further round the floor gets pale, and from the south-east everybody shows their shaded side. The four portraits share one lens (`LENS`): the same distance, the same angle. `turned()` in `scenes.js` sets people up so that they face the camera wherever it stands.

**If only the look of the game has changed**, one command does everything: `tools/film/again.sh` builds the game as it is in this folder, films, encodes, takes the pictures, and puts old and new side by side in a folder that it names at the end. `tools/film/again.sh hero story buy-bunker` does the same for these alone. Look at every pair before you merge. Compare first whether a film really looks old, with `STILLS` from below: what changed for matches shows in "How a match goes", and what changed for low cameras (`Camera.shot`: paint, heads, buildings from close by) in everything else.

To work on a scene:

1. Make a copy of the game to film: `npx vite build --outDir /tmp/film` and `npx vite preview --outDir /tmp/film --port 5299`.
2. `STILLS=0,3,6 node tools/film/film.cjs http://localhost:5299 /tmp/shots hero` saves single frames in seconds. Look at those until the scene is right, then leave `STILLS` out to film. To find a camera, `LAB=5700 node tools/film/film.cjs http://localhost:5299` keeps a scene open and answers in a second or two: `curl 'localhost:5700/open?scene=hero&t=2' -o still.jpg`, and `/see?from=...` for the same moment from somewhere else (see `lab` in `film.cjs`). `WORKERS=3` uses three processor cores; without a graphics card everything then takes about 40 minutes, and step 3 about 15. `SHARP=1 SCALE=0.5` makes a quick film to judge the motion, five times as fast.
3. `tools/film/encode.sh /tmp/shots` makes the films for the page, but not while others are being filmed. `node tools/film/pictures.cjs http://localhost:5173 http://localhost:5299` makes the pictures of the board, the two starts, the shop, the skins and `public/share.jpg`, with a dev server running for the first address.

The films loop without a jump because the end of each fades into its beginning. In the close-ups the camera sways back to where it began within a whole number of shots or steps (`loop` in `scenes.js`, and the same length in `encode.sh`), so even that fade hardly shows. Three things get in the way of a camera that is not a player's, so `scenes.js` changes them there: spent casings are left out, the walls of a new building do not come down from the sky, and the walls and the ceiling of the hall are gone once the camera looks down, because it flies through them.

## Weak spots

- Nobody new has seen it yet, so whether it makes people press the button is a guess.
- Counting visits would need an outside service or a server. There is none, so nobody knows how many people come or leave.
- GitHub Pages allows about 100 GB of downloads a month. The first screen with its film is about 3.6 MB, and someone who watches the whole page downloads about 14 MB. With the game on top (about 12 MB, see [hosting.md](../hosting.md)) that is enough for about 3,800 people a month who watch everything and then play.
- The films were seen playing in Chromium and Firefox. The copy of Safari's engine we can use here plays no MP4, so there the page was checked with films in another format. A browser that plays none of them shows the still pictures, tells every step of the match in full, and the nuke's button opens the game.
