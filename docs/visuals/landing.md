# Landing page

What a visitor sees first, at https://aptyll.github.io/Zone-Control/. Built 2026-12-25. The game is one click behind it, at `/play`.

## Its job

One stranger, one question: "what is this, and do I want to try it?" The first screen answers with the game itself: you run with your own soldiers at a red wall of shields, a nuke clears it, another one answers, and then you see the whole board. Beside it stands how to win and one button. Someone new goes straight into the guided match. Someone who has played before sees their own picture, name and level, and the button opens the menu. A phone cannot run the game well, so there the button sends the link to a computer.

## What stands where

1. **Opening**: name, how to win, one button, how long a match takes, what it needs. It is a little shorter than the window, so the next headline shows.
2. **How a match goes**: five short scenes with a caption each. This is the only part that teaches, so it shows the mouse too.
3. **The four soldiers**, each on the tile that makes it, with a small map of its ring.
4. **The nuke**. It goes off when you press the button, or by itself when you get there. After the blast the main button opens the game.
5. **What kills buy**: six pictures with prices.
6. **Skins and backgrounds**: four soldiers who change their armor, and the place behind them, by themselves until the visitor picks one. The words stand in the sky at the left and the choices at the bottom, so the soldiers and the place stay free. On a tall screen the words stand above the picture.
7. **Modes**, which open the game's own chooser with that mode picked, and **questions**.
8. **The end**: an army that waits, and the same button again.

## Rules

1. **Only true things.** No invented reviews, player numbers or awards, and nothing promised that is not live. Names, prices, unit descriptions, skins and starting places come from the game when the page is built (`src/landing/facts.ts`, the `%WORDS%` in `index.html`). If you write a sentence about a rule, check it in `src/sim` first. How long a match takes is written by hand in `index.html`, twice. It comes from [balance-testing.md](../design/balance-testing.md#3-match-pace): 43 game minutes are about half an hour. The 15 to 25 minutes of a first match on Easy come from the test players in [onboarding.md](../design/onboarding.md).
2. **Only real footage.** Every film is the real simulation drawn by the real renderer. The opening and the match story are matches between computer players. The soldiers, the shop, the nuke, the skins and the end are set up like a test scene, inside the game's rules.
3. **Low cameras sell, the player's camera explains.** Films may look from where no player can (`crane` in `tools/film/scenes.js`), because that is where the models are at their best. "How a match goes" is always filmed from above, exactly as a player sees it, and says so, so nobody is surprised after the click.
4. **You are blue, and blue is what you can press.** Nothing glows, no bright or neon colors (Noah, 2026-11-28).
5. **One left edge.** Every headline, picture and line of text starts at `--side`. Text never covers a soldier: pictures leave room for it over their heads, where the page makes the hall darker so that no lamp gets into the words.
6. **One walk to the center.** Every section with words is a tile: a black seam, an inlaid line, and the floor pattern of its ring, a shade lighter each time.
7. **It stays light.** The words and one picture show at once. Every film but the first loads when it comes near.
8. **It works without its script:** words, still pictures and every link. Films wait for someone who asks their system for less motion or less data.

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

The soldiers, the army, the skins and the shop are set up by hand, so any version of the game can film them. The opening, the match and the nuke are played by the simulation, and **any change to the rules or the computer players makes another match**. Their seeds and times in `tools/film/scenes.js` belong to one version of `src/sim`: they were all found and filmed on 2026-12-25, with the simulation of 513c137 and the looks of 61ea8e4 to 513c137. If only the look changes, everything can be filmed again as it is.

When the rules have changed, find new moments first: `npx tsx tools/film/scout.ts 1 8` plays eight matches between computer players and lists nukes with how many soldiers they killed, the fights that paid best, and the bunkers that fell. Three or four of these at once keep the processor busy. What was chosen, and why:

| Scene | Seed and second | What makes it work |
| --- | --- | --- |
| `hero` | 21, 648 | Your army runs at a dense red line, and your nuke lands in it two seconds later. The best of 24 matches |
| `start`, `send` | 11, 13 and 30 | Fifteen soldiers wait beside the first bunker, then the mouse sends them off |
| `clash` | 11, 209 | Two lines, one color each, and the whole red one falls |
| `place`, `made` | 11, 344 and 433 | The tile next to the center is free, and 90 seconds later the first Brute walks out |
| `last` | 20, 1247 | A finished red bunker burns and blows up |

Behind every look from low down stands the Lighting Rig (`BACKGROUND` in `scenes.js`), the background that every new player starts with. Noah liked it best with two others, and it is the one that suits an arena. Each skin stands in another place ([backgrounds.md](backgrounds.md)), which lights the soldiers in its own way.

Where the camera stands decides how good the soldiers look. The arena's lamp is in the west, a little to the north. From the south-west (a `yaw` of -30 to -80) the floor is dark and the soldiers are lit. At -50 to -80 a Brute's shield mirrors the lamp and turns white, further round the floor gets pale, and from the south-east everybody shows their shaded side. `turned()` in `scenes.js` sets people up so that they face the camera wherever it stands.

1. Make a copy of the game to film: `npx vite build --outDir /tmp/film` and `npx vite preview --outDir /tmp/film --port 5299`.
2. `STILLS=0,3,6 node tools/film/film.cjs http://localhost:5299 /tmp/shots hero` saves single frames in seconds. Look at those until the scene is right, then leave `STILLS` out to film. `WORKERS=3` uses three processor cores; without a graphics card everything then takes about 30 minutes, and step 3 about 15.
3. `tools/film/encode.sh /tmp/shots` makes the films for the page, but not while others are being filmed. `node tools/film/pictures.cjs http://localhost:5173 http://localhost:5299` makes the pictures of the shop, the skins and `public/share.jpg`, with a dev server running for the first address.

The films loop without a jump because the end of each fades into its beginning. In the close-ups the camera sways back to where it began within a whole number of shots or steps (`loop` in `scenes.js`, and the same length in `encode.sh`), so even that fade hardly shows. Three things get in the way of a camera that is not a player's, so `scenes.js` changes them there: spent casings are left out, the walls of a new building do not come down from the sky, and the walls and the ceiling of the hall are gone once the camera looks down, because it flies through them.

## Weak spots

- Nobody new has seen it yet, so whether it makes people press the button is a guess.
- Counting visits would need an outside service or a server. There is none, so nobody knows how many people come or leave.
- GitHub Pages allows about 100 GB of downloads a month. Someone who watches the whole page downloads about 15 MB, on top of the game itself, so that is enough for about 6,000 such visitors.
- The films were seen playing in Chromium and Firefox. The copy of Safari's engine we can use here plays no MP4, so there the page was checked with films in another format. A browser that plays none of them shows the still pictures, and the nuke's button opens the game.
