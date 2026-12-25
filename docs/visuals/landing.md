# Landing page

What a visitor sees first, at https://aptyll.github.io/Zone-Control/. Built 2026-12-25. The game is one click behind it, at `/play`.

## Its job

One stranger, one question: "what is this, and do I want to try it?" The first screen answers with the game itself: the shoulders of your own soldiers, a nuke, and then the whole board. Beside it stands how to win and one button. Someone new goes straight into the guided match. Someone who has played before sees their own picture, name and level, and the button opens the menu. A phone cannot run the game well, so there the button sends the link to a computer.

## What stands where

1. **Opening**: name, how to win, one button, how long a match takes, what it needs. It is a little shorter than the window, so the next headline shows.
2. **How a match goes**: five short scenes with a caption each. This is the only part that teaches, so it shows the mouse too.
3. **The four soldiers**, each on the tile that makes it, with a small map of its ring.
4. **The nuke**. It goes off when you press the button, or by itself when you get there. After the blast the main button opens the game.
5. **What kills buy**: six pictures with prices.
6. **Skins**: four soldiers who change their armor by themselves until the visitor picks one.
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

**The page waits for this now.** While these films were made, the arena got a warmer lamp and other materials (0616e2d), and more is planned. All pictures and films show the arena before that, so at least they fit each other. Film everything again when the arena's look has settled, and put the Knights among the skins then.

The soldiers, the army, the skins and the shop are set up by hand, so any version of the game can film them. The rest are matches and a battle, and **any change to the rules or the computer players makes other ones**. So the seeds and times in `tools/film/scenes.js` belong to one version of the simulation:

| Scenes | Filmed with |
| --- | --- |
| All looks from low down: `hero`, `nuke`, the soldiers, `army`, the skins, the shop | the look of 5b41523 and `src/sim` of c6dfe58, plus the backgrounds: `src/render/three/backgrounds/` of 089bf1f and the few lines of that commit in `arena/floor.ts`, `arena/index.ts`, `threeView.ts`, `style.ts` and `view.ts` |
| `start`, `send`, `clash`, `made`, `last` | the look of 5b41523 and `src/sim` of c6dfe58 |
| `place` | ab4e2b9, which has a new preview for placing a bunker |

Behind every look from low down stands the Lighting Rig (`BACKGROUND` in `scenes.js`), the background that every new player starts with. Noah liked it best with two others, and it is the one that suits an arena. The place lights the soldiers by itself now ([backgrounds.md](backgrounds.md)). The arena's new lamp stands at the upper left: a camera from the south-west (a yaw around -45) sees the bright side of the soldiers, and one from the south-east, where most of these stood, the side in the shade.

1. Make a copy of the game to film: `npx vite build --outDir /tmp/film` and `npx vite preview --outDir /tmp/film --port 5299`. For a match, do that in a worktree with the versions above and a link to `node_modules`. The simulation of c6dfe58 no longer fits the newest look (the build fails), so once that has changed enough, find new moments instead: `npx tsx tools/film/scout.ts 1 12` plays matches and lists the biggest fights.
2. `STILLS=0,3,6 node tools/film/film.cjs http://localhost:5299 /tmp/shots hero` saves single frames in seconds. Look at those until the scene is right, then leave `STILLS` out to film. `WORKERS=4` uses four processor cores; without a graphics card everything takes about 25 minutes.
3. `tools/film/encode.sh /tmp/shots` makes the films for the page, but not while others are being filmed. `node tools/film/pictures.cjs http://localhost:5173 http://localhost:5299` makes the pictures of the shop, the skins and `public/share.jpg`, with a dev server running for the first address.

The films loop without a jump because the end of each fades into its beginning. Two things are drawn for a look from above and get in the way from low down, so `scenes.js` changes them there: spent casings are left out, and the walls of a new building do not come down from the sky.

## Weak spots

- Nobody new has seen it yet, so whether it makes people press the button is a guess.
- Counting visits would need an outside service or a server. There is none, so nobody knows how many people come or leave.
- GitHub Pages allows about 100 GB of downloads a month. Someone who watches the whole page downloads about 15 MB, on top of the game itself, so that is enough for about 6,000 such visitors.
- The films were seen playing in Chromium and Firefox. The copy of Safari's engine we can use here plays no MP4, so there the page was checked with films in another format. A browser that plays none of them shows the still pictures, and the nuke's button opens the game.
