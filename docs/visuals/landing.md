# Landing page

What a visitor sees first, at https://aptyll.github.io/Zone-Control/. Built 2026-12-25. The game is one click behind it, at `/play`.

## Its job

One stranger, one question: "what is this, and do I want to try it?" The first screen answers with the game itself (the whole board, then a fall into the fight for the center) and one button. Someone new goes straight into the guided match. Someone who has played before sees their own picture, name and level, and the button opens the menu. A phone cannot run the game well, so there the button sends the link to a computer.

## Rules

1. **Only true things.** No invented reviews, player numbers or awards, and nothing promised that is not live. Names, prices, unit descriptions and starting places come from `src/config.ts` when the page is built (`src/landing/facts.ts`, the `%WORDS%` in `index.html`). If you write a sentence about a rule, check it in `src/sim` first.
2. **Only real footage.** Every film is the real simulation drawn by the real renderer. The opening and the four moments are matches between computer players. The soldiers, the shop and the nuke are set up like a test scene, inside the game's rules.
3. **One walk to the center.** Every section is a tile: a black seam, an inlaid line, and the floor pattern of its ring, a shade lighter each time. The last one is the center. A new section goes where its ring is.
4. **Blue is for what you can press** and for your own soldiers. Nothing glows, no bright or neon colors (Noah, 2026-11-28).
5. **It stays light.** The words and one picture of about 35 KB show at once. Somebody who only sees the first screen downloads about 4.5 MB, most of it the opening film; every other film loads when it comes near.
6. **It works without its script:** words, still pictures and every link. Films wait for someone who asks their system for less motion or less data.

## Files

| What | Where |
| --- | --- |
| The page | `index.html` (the game is `play.html`) |
| Look, behavior, facts from the config, greeting of a returning player | `src/landing/style.css`, `main.ts`, `facts.ts`, `you.ts` |
| Films and pictures | `src/landing/media/`, made by the tools below. The preview other sites show for the link is `public/share.jpg` |
| Checks | `tests/landing.test.ts`, and `node tools/landing-e2e.cjs <url>` in a real browser |

## Addresses

- `/` with nothing after it is the landing page. With anything after a `?` it goes on to `/play` and takes it along, because the game lived there first: invites (`?match=`), the speed test (`?bench`) and every test switch. Only marks that other sites add to count visits (`utm_...`, `fbclid` and so on) stay. The list is in the first script of `index.html`.
- `/play` is the menu, `/play?choose` skips its welcome and shows the modes, `/play?tutorial` starts the guided match at once. If the computer draws the simple graphics, `?tutorial` opens the menu with the note about that instead.
- Any other address shows `404.html`, which also catches `/Play` and `/play/`. The public address itself is in `src/brand.ts`.
- `play.html` has to stay next to `index.html`, not in a folder of its own: the game loads its art from addresses next to its page.

## Filming again

Do this when the look of the game has changed enough that the page shows an old one. The films from 2026-12-25 show the game of commit fb784e3, and the seeds in `scenes.js` belong to that version.

1. `npx vite build --outDir /tmp/film && npx vite preview --outDir /tmp/film --port 5299`. Film a built copy, not the dev server, or saving a file reloads the page in the middle of a shot.
2. `npx tsx tools/film/scout.ts 1 12` plays matches between computer players and lists the biggest fights. **Any change to the rules or the computer players makes other matches**, so the seeds and times in `tools/film/scenes.js` have to be looked up again. Pick a fight with all four teams for `hero`, and for `MATCH` one that Blue and Aqua win, with its times for the four moments. Write those times into the captions in `index.html` too.
3. `STILLS=0,3,6 node tools/film/film.cjs http://localhost:5299 /tmp/shots hero` saves single frames in seconds. Look at those until the scene is right, then leave `STILLS` out to film. Without a graphics card a second of film takes about 12 seconds.
4. `tools/film/encode.sh /tmp/shots` makes the files for the page. `node tools/film/pictures.cjs http://localhost:5173 http://localhost:5299` makes the pictures of the shop and `public/share.jpg`, with a dev server running for the first address.

The films loop without a jump because the end of each fades into its beginning.

## Weak spots

- Nobody new has seen it yet, so whether it makes people press the button is a guess.
- Counting visits would need an outside service or a server. There is none, so nobody knows how many people come or leave.
- GitHub Pages allows about 100 GB of downloads a month. Someone who watches the whole page downloads about 10 MB, on top of the game itself.
