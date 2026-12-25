# Collection: skins, profile pictures and levels

Noah, 2026-12-24: "a profile picture and maybe a loot system where you can collect skins for units and different kinds of profile pictures". Told to him as assumptions, not yet confirmed: everything is earned by playing and never bought, and it only changes looks. Everything else here is the collection thread's judgment. Code: `src/collection/`. Numbers: `COLLECTION` in `src/config.ts`.

## State

| Part | State |
| --- | --- |
| Owning and choosing items, points and levels, what a crate holds | Built, tested |
| Skins on the units: 20 finishes for each of the six types, 120 in all | Built ([../visuals/skins.md](../visuals/skins.md)) |
| The Collection page and opening crates | Built. `menu.open('collection')`, or with a slot (`'skin.brute'`, `'pictures'`) to open it there |
| The level bar and the crate after a match, on the last card of the tutorial, and on the first page | Built |
| More pictures, showing skins to others online, special skins with their own armor | Next |

## Rules

1. **Looks only.** No item changes a number in the simulation, and none may make a unit harder to see or to recognize than its standard look.
2. **One bar.** Playing fills one level bar. Every level gives one crate. There are no second currencies, no shop, no keys and nothing that runs out.
3. **A crate is a choice, not a gamble.** It shows three items and the player takes one. It never holds something they already have, and what they leave behind can come back. While there are both, it always has a skin and a picture.
4. **Pay for playing to the end, not for playing selfishly.** Points come from real time played, plus a win bonus. Kills and minerals pay nothing, or people would play worse for their partner to earn more. Leaving an online match pays nothing; leaving a match against computers pays for the time.
5. **A new player opens a crate within minutes.** Finishing the tutorial is worth exactly the first level. The first crate has a skin for a Trooper, a Raider and a Brute, because those come first in the very next match, and one of them is rare.
6. **Computer players wear the standard look**, so a new player learns the standard shapes first.

## How much it pays

10 points a minute (up to 45 minutes) and 100 for a win. Levels take 100, 150, 200, 250 and then 300 points each. A 20 minute win is 300 points, about one crate; a 20 minute defeat is two thirds of one. These are starting values, not tested with players. Matches played before the collection existed count once.

## The page

Left: the unit types and the profile pictures, each as it looks now. Middle: the open one, large, on a tile of the arena; the mouse turns it. Right: the level, and everything there is for it, what the player has first. **One click wears it**, there is no second button. Something locked can be looked at the same way.

## After a match

`reward.ts` puts the level on other screens, through `addPart` ([menus.md](menus.md#add-a-part-to-a-screen)). A crate opens over the screen it was opened from, and closing it goes back there.

- **End screen:** one row with the level, the bar, and what paid for it ("+86 for playing, +100 for winning"). The bar fills once, a second after the result, because the result comes first. A new level plays the upgrade sound and brings the button "Open crate". With Screen shake off it stands there full at once. A match that pays nothing shows no row.
- **Last card of the tutorial:** the first crate, one line and one button, above "Play a real match".
- **First page:** the same line beside the choices while a crate waits, and nothing when none does. Together with the mark on the tab that is all: no pop-ups and no countdowns.

"Play again" stays the only large button on the end screen, and it must be in view without scrolling, also in a window of 1366 by 600 pixels. To make room, short windows leave out the small graph of the match and move the rows of the table closer together.

## Opening a crate

`crateShow.ts` moves it, `crateLayer.ts` has the words and buttons. The crate drops in, its front falls open, and what is in it comes out onto three tiles, the largest in the middle. The player picks one: the others go back inside, the crate leaves, and the camera goes to the one that stays. It is worn at once, and one click takes the old look back.

- About two seconds from the button to the choice. A click anywhere skips even that, and so does turning off Screen shake.
- "Decide later" and Esc lose nothing: the crate waits with the same three items.
- How rare something is shows as one to three small diamonds, not as a color, because colors belong to players.
- No spinning wheel, no near misses, no countdown, no flashing lights: it is a choice, so it should look like one.

## Items

`src/collection/catalog.ts` lists them all. It is plain data without a browser, so the match server can read it too. Skins come in sets: a finish has a skin for every unit type, so a whole army can match. An id such as `brute.frost` or `pic.trooper` is saved in browsers and sent to other players: **never rename or reuse one.** Three tiers, `common`, `rare` and `legendary`, decide how often an item is in a crate.

What a player has is saved under `zc-collection` through `Saved` ([player-profile.md](player-profile.md#where-it-is-kept)). Without accounts nobody can prove what they own: somebody who edits their browser's storage can wear anything. That is fine while items only change looks.

## Using it from other code

From `src/collection`: `myPicture()`, `pictureEl(id, px)`, `playerLevel()` (`{ level, have, need }`), `cratesWaiting()`, `chosen(slot)`, `lastReward()` and `onCollectionChange(f)`. A picture is an octagon, like a player everywhere else; set `--edge` on it for a rim in a player's color.

## Checking a change

- `npx vitest run tests/collection.test.ts`
- `node tools/collection-e2e.cjs http://localhost:5199/ [screenshotDir]`: a new player, the tutorial, crates, wearing and taking off, a match and its end. 15 seconds; with `RENDERER=three` about two minutes without a graphics card, so run `PARTS=new,crates` and `PARTS=tutorial,match` at the same time.

## Profile pictures

Rendered from our own models by `art/collection/pictures.py`, 320 pixels square, 10 to 20 KB each:

```
/path/to/venv/bin/python art/collection/pictures.py trooper     # needs the bpy and pillow packages, see docs/visuals/forge-units.md
```

1. One big subject, seen from close by and lighter than the plate behind it. Check it at 24 pixels.
2. The game cuts the corners off. Keep the subject away from them.
3. Calm paint, no glow. The lines behind a soldier are those of the floor tile that makes it.
4. Add the picture to the catalog. A test checks that its file exists.
