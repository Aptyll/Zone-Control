# Collection: skins, profile pictures and levels

Noah, 2026-12-24: "a profile picture and maybe a loot system where you can collect skins for units and different kinds of profile pictures". Told to him as assumptions, not yet confirmed: everything is earned by playing and never bought, and it only changes looks. Everything else here is the collection thread's judgment. Code: `src/collection/`. Numbers: `COLLECTION` in `src/config.ts`.

## State

| Part | State |
| --- | --- |
| Owning and choosing items, points and levels, what a crate holds | Built, tested |
| Six starting pictures and the page to choose one | Built. The page opens from the profile: `menu.open('collection')` |
| Skins on the units, more pictures, opening crates, showing them to others online | Next |

## Rules

1. **Looks only.** No item changes a number in the simulation, and none may make a unit harder to see or to recognize than its standard look.
2. **One bar.** Playing fills one level bar. Every level gives one crate. There are no second currencies, no shop, no keys and nothing that runs out.
3. **A crate is a choice, not a gamble.** It shows three items and the player takes one. It never holds something they already have, and what they leave behind can come back. While there are both, it always has a skin and a picture.
4. **Pay for playing to the end, not for playing selfishly.** Points come from real time played, plus a win bonus. Kills and minerals pay nothing, or people would play worse for their partner to earn more. Leaving an online match pays nothing; leaving a match against computers pays for the time.
5. **A new player opens a crate within minutes.** Finishing the tutorial is worth exactly the first level. The first crate is all skins, because those are seen in the very next match.
6. **Computer players wear the standard look**, so a new player learns the standard shapes first.

## How much it pays

10 points a minute (up to 45 minutes) and 100 for a win. Levels take 100, 150, 200, 250 and then 300 points each. A 20 minute win is 300 points, about one crate; a 20 minute defeat is two thirds of one. These are starting values, not tested with players. Matches played before the collection existed count once.

## Items

`src/collection/catalog.ts` lists them all. It is plain data without a browser, so the match server can read it too. An id such as `pic.trooper` is saved in browsers and sent to other players: **never rename or reuse one.** Three tiers, `common`, `rare` and `legendary`, decide how often an item is in a crate.

What a player has is saved under `zc-collection` through `Saved` ([player-profile.md](player-profile.md#where-it-is-kept)). Without accounts nobody can prove what they own: somebody who edits their browser's storage can wear anything. That is fine while items only change looks.

## Using it from other code

From `src/collection`: `myPicture()`, `pictureEl(id, px)`, `playerLevel()` (`{ level, have, need }`), `cratesWaiting()`, `chosen(slot)`, `lastReward()` and `onCollectionChange(f)`. A picture is an octagon, like a player everywhere else; set `--edge` on it for a rim in a player's color.

## Profile pictures

Rendered from our own models by `art/collection/pictures.py`, 320 pixels square, 10 to 20 KB each:

```
/path/to/venv/bin/python art/collection/pictures.py trooper     # needs the bpy and pillow packages, see docs/visuals/forge-units.md
```

1. One big subject, seen from close by and lighter than the plate behind it. Check it at 24 pixels.
2. The game cuts the corners off. Keep the subject away from them.
3. Calm paint, no glow. The lines behind a soldier are those of the floor tile that makes it.
4. Add the picture to the catalog. A test checks that its file exists.
