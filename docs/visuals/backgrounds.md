# Backgrounds

What stands around the arena when it is seen from low down: behind the main menu, on the Collection page, and in the films of the landing page. A match shows none of this and pays nothing for it. There the camera looks down and stays over the board, so even with a background only a thin strip of its ground would show at the edges (tried on 2026-12-25 with six of them). It would also be a change from the original, so ask Noah first.

Players collect them like skins ([../design/collection.md](../design/collection.md)). Noah, 2026-12-25, about ten samples: "3, 9, and 10 are good, could you have those as skins? For the background, and add a few more". Those three are Lighting Rig, Rising Tiles and Storm. The other five are the landing page thread's choice.

| | Name | In `style.ts` | What it is |
| --- | --- | --- | --- |
| ![](../../public/forge/backgrounds/rig.webp) | Lighting Rig | `rig` | A round training hall with doors, a gallery and a ring of lamps. Everybody starts with it, and the landing page's films use it |
| ![](../../public/forge/backgrounds/tiles.webp) | Rising Tiles | `tiles` | The board goes on in all directions, but its tiles rise into towers. Now and then one glides to another height |
| ![](../../public/forge/backgrounds/storm.webp) | Storm | `storm` | A dark sea under heavy clouds, with lightning far behind them |
| ![](../../public/forge/backgrounds/dunes.webp) | Desert Dusk | `dunes` | Dunes in the last light of the day |
| ![](../../public/forge/backgrounds/forest.webp) | Old Forest | `forest` | Giant trunks in the mist |
| ![](../../public/forge/backgrounds/orbit.webp) | High Orbit | `orbit` | Space, over a planet with clouds and air, and its moon |
| ![](../../public/forge/backgrounds/aurora.webp) | Northern Lights | `aurora` | Snowy peaks at night |
| ![](../../public/forge/backgrounds/sea.webp) | Deep Sea | `sea` | Under a dome at the bottom of the sea, with others like it around |

## Rules

1. **Soldiers and tiles lead.** A background is darker than any soldier and its colors are muted. Its lightest part is a haze low behind the armies, because that is what makes them stand out.
2. **One idea each**, that a card 160 pixels wide still shows. If two look alike at that size, drop one.
3. **It is a place, not a picture.** The board ends in an edge, the place begins below it, and it goes all the way around: players can drag the camera.
4. **Few and small lights.** Nothing neon and no bright area larger than a lamp, a sun or a gap in the clouds (Noah dislikes bright lights everywhere).
5. **Calm.** What moves takes many seconds. The one exception is the Storm's lightning: a soft double flash in about a tenth of the picture, every eleven seconds. With "Screen shake" off it all stands still, at second `PLACE.still`.
6. **Its light falls on the board.** Under the light of a match every place looked like a picture behind the soldiers. The tiles take on its color, the soldiers only a hint of it: team colors have to stay what they are.
7. **No toy colors.** A soldier who fills half the window has the same calm blue as in the Collection, on the buttons and in the logo. Until 2026-12-27 it was half again as strong here, and the first screen looked more like a toy than the rest of the game. `node tools/backgrounds/paint.cjs` measures it.
8. No animals, no rust, no quarry. Turned down by Noah before: Skyglass Citadel, Moonwell Court, Astral Sanctum.

## How it is put together

Everything is in `src/render/three/backgrounds/`. Every number is in `style.ts`.

- `index.ts` builds a background the first time it is asked for, lets the browser compile its shaders meanwhile, and brings it out of the dark when it is ready. It draws only while `Camera.shot` is set.
- `kit.ts` has what they share: the air (haze along the horizon, dark above, a lighter part in front), a full window of sky, paint for solid things that sinks into that air, lamps, cones of light, slanted beams, and drifting dust. `Shape` makes walls, bars and fins, and `ring` repeats them all around.
- `land.ts` makes ground from a height at every place: dunes, mountains, the bottom of the sea. `noise.ts` draws one picture of clouds and ridges at the start, and all skies and surfaces look things up in it. That costs far less than working the noise out for each pixel.
- **The front.** Each one has a best side, and it turns that to where the camera looks first. `kit.room` turns with it. `kit.ground` stays in line with the tiles of the board. In a shader the front is `F`, to its right is `R`, and `aside(r)` is the angle between a direction and the front.
- **Light.** `onBoard` in a place's numbers says what the arena's lamp and the light from all around are multiplied with. `Backgrounds.shine` sets both while the camera is low and gives a match its own light back.
- **Front light.** `PLACE.front` is a soft, nearly white light from behind the viewer, as a photographer would put it there. Nearly all the light on the side of a soldier that you see comes from it, so its color decides what paint and steel look like. The floor shows little of it. It is the same in every place, with only `hint` of the place's color, and it stands on the side from which the camera looks first.
- **Paint.** Player colors are made for soldiers a few millimeters tall. The larger soldiers are in the picture of a low camera, the more of the calm color of the HUD they get (`PLACE.calmPaint`, `calmPaint` in `threeView.ts`). A match keeps the strong one.
- **Order.** Solid things are drawn after the game's own, and the sky last, so what the armies cover costs nothing.
- **Bunkers.** They have a second shape for looks from close by, with bolted plates and a real doorway. See [arena.md](arena.md#seen-from-close-by).
- The floor ends with the board while the camera is low (`OUTLINE` in `arena/floor.ts`), and `kit.ts` puts an edge around it.

`?background=<name>` on `/play` shows one that you do not own.

## Add one

1. Add its name to `BACKGROUNDS` and its numbers to `style.ts`, write `<name>.ts`, and add it to `PLANS` in `index.ts`. Names are saved in browsers: never rename or reuse one.
2. Look at it behind the menu at 16:9, on a narrow window and on a very wide one, on the Collection page with the camera dragged to both sides, and over half a minute.
3. Tune `onBoard` until the floor looks like a part of the place. Then `node tools/backgrounds/paint.cjs <url of the game page> <name>` says whether the soldiers still have their color. It needs the dev server.
4. Take its picture: `node tools/backgrounds/pictures.cjs http://localhost:5173/play.html <name>`.
5. Add it to the catalog (`src/collection/catalog.ts`). A test checks that every background has an item and a picture.

## What it costs

Measured 2026-12-25 without a graphics card, one processor core, 1280 x 720 pixels full of background. Good for comparing them with each other, and for nothing else:

| rig | sea | orbit | tiles | dunes | storm | forest | aurora |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 44 ms | 99 | 129 | 115 | 123 | 140 | 151 | 224 |

One picture of the opening film, with two armies on the board, takes about 1,400 ms in the same test. In a menu or a film a background fills only a third of the window or less, so it adds a few percent. How it runs on a real graphics card has not been measured.

## Tried and dropped

- Of the samples: a quiet hall, light shafts, a hall with statues, a stadium with a crowd (the game has none), live screens, an open gate, giants in the dark. Noah picked the three above from them.
- An arena above the clouds: bright white clouds took the eye away from the soldiers, and in the dark nobody could tell what they were.
- A ring around the planet: it read as a hard beam of light.
