# Collection: skins, backgrounds, profile pictures and levels

Noah, 2026-12-24: "a profile picture and maybe a loot system where you can collect skins for units and different kinds of profile pictures". Told to him as assumptions, not yet confirmed: everything is earned by playing and never bought, and it only changes looks. Everything else here is the collection thread's judgment. Code: `src/collection/`. Numbers: `COLLECTION` in `src/config.ts`.

## State

| Part | State |
| --- | --- |
| Owning and choosing items, points and levels, what a crate holds | Built, tested |
| Skins on the units: 20 finishes for each of the six types, 120 in all | Built ([../visuals/skins.md](../visuals/skins.md)) |
| The Collection page and opening crates | Built. `menu.open('collection')`, or with a slot (`'skin.brute'`, `'pictures'`) to open it there |
| The level bar and the crate after a match, on the last card of the tutorial, and on the first page | Built |
| 34 profile pictures: soldiers, pieces of armor, things of the arena, and insignia for 11 milestones | Built. See [Profile pictures](#profile-pictures) |
| Eight backgrounds: what stands around the arena behind the main menu | Built ([../visuals/backgrounds.md](../visuals/backgrounds.md)) |
| In online matches everybody sees the skins and pictures of the others | Built |
| Special skins with their own armor, as legendary items | Five are built, so a whole army can match: the Knight Trooper, Raider, Brute, Sniper and Howitzer ([../visuals/skins.md](../visuals/skins.md#special-skins)) |

## Rules

1. **Looks only.** No item changes a number in the simulation, and none may make a unit harder to see or to recognize than its standard look.
2. **One bar.** Playing fills one level bar. Every level gives one crate. There are no second currencies, no shop, no keys and nothing that runs out.
3. **A crate is a choice, not a gamble.** It shows three items and the player takes one. It never holds something they already have, and what they leave behind can come back. While there are both, it always has a skin and a picture. The third item is a second skin, or in half of the crates a background (`COLLECTION.backgrounds`): there are over a hundred skins, so by chance alone a background would almost never come.
4. **The best things come at a known time, not by luck.** The crate of every fifth level has a legendary item in it, next to a skin and a picture, while there are any left to get. The page says which level is next. If the player takes something else, it comes back five levels later.
5. **Pay for playing to the end, not for playing selfishly.** Points come from real time played, plus a win bonus. Kills and minerals pay nothing, or people would play worse for their partner to earn more. Leaving an online match pays nothing; leaving a match against computers pays for the time.
6. **A new player opens a crate within minutes.** Finishing the tutorial is worth exactly the first level. The first crate has a skin for a Trooper, a Raider and a Brute, because those come first in the very next match, and one of them is rare.
7. **Computer players wear the standard look**, so a new player learns the standard shapes first.

## How much it pays

10 points a minute (up to 45 minutes) and 100 for a win. Levels take 100, 150, 200, 250 and then 300 points each. A 20 minute win is 300 points, about one crate; a 20 minute defeat is two thirds of one. So level 5, and with it the first legendary skin, comes after two or three matches, and the next one after about six more. Matches played before the collection existed count once.

**[Measured, 2026-12-26]** 52 whole matches with a computer in the person's seat took 28 real minutes and paid 335 points on average: about one crate a match and two to three an hour, in both modes and on every level. So the numbers fit how long matches last today. After a change of the pace run `tools/rewards.ts` again. No real player has tried it yet.

## The page

Left: the unit types, the backgrounds and the profile pictures, each as it looks now. Middle: the open one, large, on a tile of the arena; the mouse turns it. A background fills the whole window behind the soldiers of the main menu instead, and the mouse moves the camera around them. Right: the level, and everything there is for it: what the player has, then what is still in crates, then what milestones give. **One click wears it**, there is no second button. Something locked can be looked at the same way, and the middle says how to get it.

## After a match

`reward.ts` puts the level on other screens, through `addPart` ([menus.md](menus.md#add-a-part-to-a-screen)). A crate opens over the screen it was opened from, and closing it goes back there.

- **Results of a match:** one row at the feet of the soldiers with the level, the bar and what the match gave ("+186", and the tooltip says what for). The bar fills once, a moment after the results open, because the result comes first. A new level plays the upgrade sound and brings the button "Open crate". With Screen shake off the bar stands there full at once. A match that pays nothing shows no row. Above it, beside the medals, the newest picture from a milestone of this match: one click uses it. Others wait in the collection with their mark.
- **Last card of the tutorial:** the first crate, one line and one button in the same place, above "Play a real match".
- **First page:** the same line beside the choices while a crate waits, and nothing when none does. Together with the mark on the tab that is all: no pop-ups and no countdowns.

None of these is a large button: "Play again", "Play a real match" and "Play" stay the only ones.

## Opening a crate

`crateShow.ts` moves it, `crateLayer.ts` has the words and buttons. The crate drops in, its front falls open, and what is in it comes out onto three tiles, the largest in the middle: soldiers run, and a picture flies out as a plaque that turns around once. So does a background, on a wide plaque. Something legendary has the middle for itself: it waits in the dark until the others stand, then walks out slowly with a sound of its own while the camera comes a little closer. The player picks one: the others go back inside, the crate leaves, and the camera goes to the one that stays. It is worn at once, and one click takes the old look back.

- About two and a half seconds from the button to the choice, one more with something legendary. A click anywhere skips even that, and so does turning off Screen shake.
- "Decide later" and Esc lose nothing: the crate waits with the same three items.
- How rare something is shows as one to three small diamonds, not as a color, because colors belong to players.
- No spinning wheel, no near misses, no countdown, no flashing lights: it is a choice, so it should look like one.

## Items

`src/collection/catalog.ts` lists them all. `slot` says where one goes: `skin.<unit>`, `background` or `picture`. It is plain data that needs no browser. Skins come in sets: a finish has a skin for every unit type, so a whole army can match. A special skin is for one unit only. An id such as `brute.frost`, `bg.storm` or `pic.trooper` is saved in browsers and sent to other players: **never rename or reuse one.** Three tiers, `common`, `rare` and `legendary`, decide how often an item is in a crate.

An item comes from one place, `from`: everybody has it from the `start`, it is in a `crate`, or a `milestone` gives it. The ones for milestones are never in a crate, so whoever wears the Crown has won both modes on every level. Nothing about them is saved here: a player has the picture while they have the milestone ([player-profile.md](player-profile.md#milestones)), so somebody who reached it before the picture existed has it at once.

| Picture | For the milestone |
| --- | --- |
| Nuke | Launch a nuke |
| Crossed Rifles | Win a match |
| North Star | Win a Free for all |
| Mended Shield | Win after being down to the last bunker |
| Star of Valor | Win on Hard |
| Sledgehammer | Destroy 30 buildings in one match |
| Lightning | Win on Normal or Hard in under 30 minutes |
| Laurels | Finish 25 matches |
| Storm | Kill 100,000 enemies |
| Wings | Win 3 matches in a row |
| Crown | Win both modes on Easy, Normal and Hard |

The first two come early on purpose: a new player sees within a match or two that milestones give pictures. The milestones page of the profile shows the picture beside every milestone that still has one to give.

What a player has is saved under `zc-collection` through `Saved` ([player-profile.md](player-profile.md#where-it-is-kept)). Without accounts nobody can prove what they own: somebody who edits their browser's storage can wear anything. That is fine while items only change looks.

## What the others see

A `Look` is the short list of ids that a player wears (`myLook()`): the picture and up to six skins. The background is not in it, because only its owner sees it. In an online match the server passes it on with the names ([online.md](online.md#skins-and-pictures)), and `Game.dress()` puts the skins on everybody's units. `playerFace(game, player, px)` is the picture of anybody in the match on screen, and `computerFace(color, px)` is what a computer player has in place of one: a Trooper in its color.

- **In the lobby** every seat shows its picture with a rim in the color of the seat. Seats of computers are dim, so the people stand out.
- **In the opening of a match** everybody's picture stands at their corner ([menus.md](menus.md)).
- **In the results** everybody's picture stands beside their name, and after a quick match also beside the question about the partner. A new picture that the player clicks there changes in the table at once.
- **On the board** units wear the skins of the player they belong to, also when a partner or a computer commands them for a while.
- **In the console** a selected soldier appears in its skin, and so does somebody else's that the player clicked on.

An id that this version of the game does not know counts as nothing, and the standard look or the first picture takes its place. Two pages of different ages can meet in one match, because a change that is only about looks does not lock anybody out.

## Using it from other code

From `src/collection`: `myPicture()`, `myBackground()`, `pictureEl(id, px)`, `playerFace(game, player, px)`, `playerLevel()` (`{ level, have, need }`), `cratesWaiting()`, `chosen(slot)`, `lastReward()` and `onCollectionChange(f)`. A picture is an octagon, like a player everywhere else; set `--edge` on it, or on what it stands in, for a rim in a player's color, and `--rim` for its width.

## Checking a change

- `npx vitest run tests/collection.test.ts`
- `node tools/collection-e2e.cjs http://localhost:5199/ [screenshotDir]`: a new player, the tutorial, crates, wearing and taking off, backgrounds, a legendary skin, a match and its end. 25 seconds; with `RENDERER=three` about four minutes without a graphics card, so run `PARTS=new,crates`, `PARTS=tutorial,match` and `PARTS=backgrounds,legend` at the same time.

## Profile pictures

Noah, 2026-12-25: "i'm not liking the animal profile pictures, i don't like that". There were 17 heads of armored animals. They are out of the game, and **nothing gets an animal theme again**, neither pictures nor skins. Whoever had one has one of the new pictures instead: `GONE` in the catalog says which, and it works on saved data, on a copy of a profile, and on what other players send. The old ids stay taken.

All pictures come from the game itself, in four kinds:

| Kind | Where from | What |
| --- | --- | --- |
| Soldiers | Six from the start; seven rare ones in crates | The models of the console portraits. The six stand ready to fight; the others show what a soldier is best at: Covering Fire, Liftoff, Shield Wall, Red Eye, Heavy Artillery, Sparks Fly, and the Knight |
| Armor | Crates, common | Three helmets and the shield of a Brute, alone and in other metals |
| Things of the arena | Crates; the Nuke comes from a milestone | The bunker, the towers and the watchtower come from the same code as in the match, the bunker in the shape it has [for a look from close by](../visuals/arena.md#seen-from-close-by). The nuke is the one on its order key. The crystal is modeled for the picture |
| Insignia | Milestones | Badges of steel, brass and enamel, because something earned should look awarded |

`art/collection/` renders them, 512 pixels square, because the plaque in the crate and on the page shows them more than 400 pixels high on a sharp screen. A minute or two each on four processor cores:

```
npx tsx tools/building-shapes.ts /tmp/shapes                          # only for the buildings: writes their shapes as the game has them
/path/to/venv/bin/python art/collection/pictures.py trooper crown    # needs the bpy and pillow packages, see docs/visuals/forge-units.md
```

`scene.py` has what they share, and that is what makes them one set: a dark room, a lamp at the upper left, strong edges from behind, one soft patch of lit smoke, and thin lines like those of the arena floor. `soldiers.py`, `arena.py` and `insignia.py` have one table row per picture, with its paint, its moment and its camera.

**Soldiers, buildings and the nuke are built like the [console portraits](../visuals/forge-units.md#portraits)** since 2026-12-27, from the same fine models, with the same worn steel, dark glass and lamps (`studio`). Before, they came from the coarse models of the match in smooth paint, and beside the new portraits they looked like toys, with bright bars for eyes. What differs, because they are smaller and carry their own paint: lighter steel, fainter seams, less varnish (`STEEL`, `SEAMS`, `VARNISH`), and an eye slit of a knight is black. So **after changing a head, the glass or a building, render these again as well**, not only the portraits. Everybody has chosen one of them: keep the pose, the paint and the lines behind it, so it stays the picture they chose.

1. One big subject, seen from close by and lighter than what is behind it. Check it at 24 pixels, in its frame.
2. The game cuts the corners off. Keep the subject away from them.
3. Calm paint. Light may come from a shot, an engine, a welder or a lens, never from the armor itself. The lamp makes dark paint pale and red paint pink: choose a darker paint or take light away (`front`), instead of a stronger color.
4. The lines behind a soldier are those of the floor tile that makes it.
5. Look at it small once more: a helmet with fins turned into the head of a bird, and spread wings into the ears of a rabbit. Both got another view.
6. Add the picture to the catalog. A test checks that its file exists.
