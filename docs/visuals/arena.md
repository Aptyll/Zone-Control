# The arena: Light Lines

The game's normal look since 2026-12-24, picked by Noah from three training-simulator concepts. A dim, satin board that shows the zones and then gets out of the way. Units and team colors are the brightest things on it.

## Rules for changing it

- The floor stays quiet. No white, no rust, no scenery, no bright lines. Light appears only where something happens.
- The area outside the board is a thin dark frame and then nothing.
- The look never changes the rules. The simulation does not know about any of this.

## What is on the board

| Ring | Makes | Line pattern |
|---|---|---|
| Outer | Trooper | Square grid |
| Second | Raider | Swept lines that point at the middle |
| Third | Brute | Hexagons |
| Center | Sniper | Range circles and a cross |

The same four patterns stand behind the soldiers and bunkers in the unit display (`src/ui/walls/`) and on the landing page (`src/landing/floor-*.svg`). Change one and you have to change it there, too.

Each ring is also one small step lighter than the one outside it. Every tile carries a quiet symbol of the unit it makes. It is lighter than the tile's lit edge, because it is the rule a new player has to learn. The same symbol is on the roof of a bunker built there.

- **Held tile:** a thin line in the owner's color around a tile with a bunker on it. If two players have a bunker on one tile, the older bunker keeps the line.
- **Bunker:** a closed, eight-sided pillbox with firing slits (Noah's pick, 2026-12-24; he did not want the old hangar's conveyor belt, or soldiers in view). The two lights on the gatehouse fill up until the next unit is ready. The door always faces the camera, because the tilted view hides a door that faces away.
- **Soldiers inside** are never shown. They walk in through the door, then their gun barrels come out of the slits that face the enemy, the slits light up, and shots start at the barrels (`garrison.ts`). Drawing only: range, damage and room are untouched. Your own and your allies' slits stay lit while someone is inside. An opponent's light up only while they shoot, so a garrison cannot be counted in advance.
- **Size:** buildings are drawn to their footprint in the simulation (`s.half`), so a balance change to a size needs no art change.
- **Leaving the bunker:** the simulation still places a new unit beside its bunker, as before. For its first second or so the unit is only *drawn* walking there, round the building, from the door (`doorWalk.ts`), so spawn rules and timing are untouched. Shots and clicks in that time use the real position.
- **Plain first versions, waiting for proper models:** the Howitzer building site.
- **Every building has one thing no other has**, so it can be told apart from the game camera without a label: Supply Cache, three ribbed cargo containers standing free on a low deck, with a loose crate on the middle one (no walls and no hatches: with them, fresh test players took it for a bunker); sensor tower, a big dish that keeps turning; shield tower, a dome held by four claws; sentry turret, four feet and twin guns; watchtower, a cut star on its roof in its holder's color (pale while nobody holds it), the same star as in the middle of the minimap. They share the bunker's armor: dark sloped walls, ribs on the corners, one large area of team paint on top. None of them has a light that is always on.
- **Materials:** armor plates are darker than the ribs and frames that hold them. Team paint is glossy enamel, a little brighter on the lamp's side, and the sign on a roof is let into it, with a smooth edge (`ARENA.building`). A bunker's roof is eight sloped plates round a raised lid: the eye lands there first, and one flat plate looked like a sticker. Every slope catches the lamp differently, and the paint keeps its size, so the owner still reads when zoomed out.
- **Building:** the foundation is there from the start, so the footprint is clear. Then the pieces come down one by one as the simulation's own progress reaches their turn, with welding sparks while a builder works (`buildingLife.ts`). A Howitzer comes up through its lift instead. A sentry turret has no build time, so it falls in within 0.28 seconds and can shoot at once, as before.
- **Damage:** thin smoke under 75% health, dark smoke and a burnt hole under 50%, open fire under 25%. Smoke rises from the back edge and flames sit on the armor, so what the building is stays readable. A building out of sight shows the holes it had when it was last seen, but never smokes.
- **Destroyed:** walls fall out, loose parts are thrown clear, and the wreck burns out and sinks into the floor after 14 seconds. The simulation frees the ground at once, as before, so the wreck lies low and units walk over it. A new building on the spot pushes it out early. The size of the blast follows the size of the building.
- **Adding or changing a building:** give it a blueprint (`arena/blueprint.ts`): its pieces, the order they land in, where it smokes and burns, and how each piece falls. Drawing, building, damage and collapse all follow from that.
- **Elite bunker:** a lit edge around the roof and team-painted plates on the ribs. **Retired bunker:** door and slits are shut and it goes dark.
- **Buildings out of sight** are dimmed on top of the fog (`structure.remembered` in `src/render/three/style.ts`), but not when the whole board is in view: there the fog alone is enough, or a roof of a few pixels is nearly black.
- **Upgraded Supply Cache:** a smaller crate with painted arrows on each outer container.
- **Howitzer building site:** a lift that brings the gun up out of a shaft as construction progresses.
- **Center mist:** one unbroken low bank on the exact line that blocks sight (`SIGHT_BLOCK`), rising from a dark slot in the floor (`arena/mist.ts`, numbers in `ARENA.mist`). It is three thin sheets above each other that figures stick out of, so an army wades through it. It has to stay plain to see, because it marks a rule, but it must never be brighter than an army. No round puffs: they looked like smudges on glass. The Canvas 2D look still has the puffs of `src/render/steam.ts`.
- **Keep the middle dark:** the center ring is the lightest, but only by a little. At the player's zoom most of the picture is floor, and a mid-gray one makes every team color look dull. Target: half of the pixels in a fight below about 55 of 255.
- **No glows on units** (Noah, 2026-12-24). No light on the floor around them and no lamps on their bodies. On the full board their bare metal turns to the team color instead (`farTint` in `forge/units/style.ts`), which is what keeps armies visible there. The same goes for anything else that only repeats what is already shown: crystals have no light pool, the watchtower no turning beam, and a held tile only its thin line.

## Where it lives

| What | Where |
|---|---|
| Every look number | `src/render/three/arena/style.ts` |
| Floor shader (tiles, lines, bays, border) | `arena/floor.ts` |
| Bunker model, slits and gun ports | `arena/bunker.ts`, shapes with eight sides in `arena/eight.ts` |
| Bunker and burnt holes as seen from close by | `arena/bunkerClose.ts`, `arena/closeup.ts` |
| Other buildings and the watchtower | `arena/buildings.ts` |
| Going up, burning, coming down | `arena/buildingLife.ts` |
| One draw call per building type, whole or in pieces | `arena/rig.ts` |
| Buildings that do not stand yet | `arena/ghosts.ts` |
| Howitzer lift, crystals, bunker floor shade, shared material | `arena/pieces.ts` |
| Symbols, shared with the 2D renderer | `src/render/symbols.ts` |
| Units | [forge-units.md](forge-units.md) |

The floor is one quad, and every kind of building is one instanced draw call. Nothing in the arena is downloaded. Only the unit models are (about 9 MB for all types and detail levels, in `public/forge/units/`).

The old quarry map is still behind `?art=forge`, for comparison. It only has stand-in models for the sentry turret and the Howitzer building site. See [forge-map.md](forge-map.md).

## How the board is lit

The hall has one large warm lamp high on the left, a little behind the board, and cool light from everywhere else (`ARENA.sun`, `ARENA.room`). So everything has a bright side, a cool side and a shadow that falls to the right, where the camera sees it. Rules that keep it working:

- **The lamp must not go further behind the board.** The camera looks at the fronts of bunkers and units; with the lamp at `z = -0.5` they went black and armies got darker than the floor. The cool strip on the player's side (`room.rimFrom`) is there to light the fronts.
- **The floor keeps its touch of blue.** Tried on 2026-12-26: with half of it taken out, blue soldiers stood out exactly as much as before (7.6 in OKLab x100, blurred, both times), and the board looked like concrete.
- **The floor is a slab per tile, not a drawing.** The edge of a tile is bright on the left and top and dark on the right and bottom. Lines and symbols are cut in, with a thin shadow in the cut. Each plate is brushed, a quarter turn from its neighbour, and mirrors the lamps a little differently, so tiles differ without a loud color.
- **A little brighter in the middle than in the corners** (`floor.pool`; the corners were much darker until 2026-12-26, which left the first minutes of every match in the dark), the same for all four corners, so no player has a darker home.
- **Neutral slate, not blue.** A bluer floor looked good empty, but took contrast from the blue teams.
- **The contact shade is small.** The real shadow does the work. On low quality there is no real shadow and the shade alone has to hold a unit to the floor, so do not remove it.
- **The collection studio has its own light** (`STUDIO.light`), because its low camera would look into the dark side.
- **Cost:** the same draw calls and triangles as before. The floor shader takes about 16% longer than the old one in the software renderer, which is the only one we can measure in. Noise computed per pixel was the expensive part, so the grain is a small picture.

## Light from shots and blasts

Light appears only when something happens. `ThreeView.flash` (`src/render/three/flashLight.ts`) is the one shared way to throw it on the world:

- Gunfire is nearly white and small. A wide orange pool turned gray armor beige, which looked like rust, and took the color out of the blue team.
- `flash.burst(x, z, radius, col, strength, seconds)`: one event; it fades by itself.
- `flash.add(x, z, radius, col, strength)`: this frame only, for something that burns.

Every light is a soft spot in one small picture of the visible ground, and floor, buildings and units add that picture to their own color. So a flash shows the tiles and lines instead of painting over them, and a thousand lights cost one draw call. `strength` 1 is about as bright as the sun; `col` is linear (`rgb('#ffb469')`). Check that the player can see the spot before you call it. New standard materials join by themselves. Do not add three.js point lights: each one makes every material slower. Numbers: `ARENA.flash`.

## Fog of war

Three steps, each clearly darker and a little cooler: in sight, seen before, never seen. Never black, because a new player has to be able to read the tile symbols on the whole board from the first second (`ARENA.fog`).

The simulation decides what is visible, cell by cell, a few times a second. `Renderer.updateFogCanvas` turns that into a picture whose cells fade (sight opens faster than it closes) and blend with their neighbours; the board, the minimap and the 2D renderer share it. The board then reads it with a smooth curve (`forge/map/fog.ts`). Timing and levels: `FOG_VIEW` in `palette.ts`. What counts as visible follows the original game, so never change that here.

**A building out of sight stays the way it was when the player's side last saw it** (`src/memory.ts`), until somebody sees its place again, as in StarCraft II ([Liquipedia](https://liquipedia.net/starcraft2/Fog_of_war), which names buildings that are finished or destroyed in the meantime too). The board, the minimap, the marks and the mouse all ask `Game.buildings()`, which gives the real building or that copy. Before 2026-12-26 the real one was drawn, only darker, so the fog showed when a bunker was finished, got better, lost health or fell.

- **The first bunkers of all enemies are known from the start** (Noah, 2026-12-26), because a match opens with the whole arena in sight. A new player sees at once whom to attack and where.
- One that falls out of sight stays as well. If it went, everybody could follow on the minimap who loses what. It goes when somebody looks there, when the player's own side brought it down, or when its owner is out, because the scores say so.
- It is for the eyes and the mouse only. The simulation keeps its own list of what a side has seen (`Fog.known`), and computer players go by that one.

## Shadows

The sun's shadow edge is a fixed width in world units, so it looks the same at every zoom. Under it sits a soft contact shade: round for figures, square for buildings (`DECAL.Shade`), and shaped like the walls for bunkers (`apronLayer`). Numbers: `ARENA.shadow.softness` and `ARENA.contact`.

## Answers to the player

All of it lives in `src/render/feedback.ts`, for both renderers. Every mark has a dark outline, so it reads on any tile and over any team color, and nothing glows.

**A whole ring under a soldier means selected.** Soldiers of an elite bunker have a short arc at their feet instead (`elite` in `src/render/three/style.ts`); their full ring looked like a selection.

The green (`FEEDBACK.go`) is quiet on purpose. The first one, a neon mint, was the loudest thing on the screen and only 2.9 (OKLab, times 100) from the player Jade, so your own soldiers wore an opponent's color. The new one is 10.5 or more from every player color, and 7.8 or more in the color-blind friendly set and with simulated red or green blindness. The price: with green blindness, green and red marks are 10.8 apart instead of 20. Keep the difference in shape, and measure again before making it paler. Look at it with the scenes `marks` and `place` of `tools/arena-shot.cjs`.

- **Selection:** a thin ring per unit and four corner marks per building. They snap in from slightly larger.
- **Move, rally, build, enter:** a green ring with four arrowheads closing in.
- **Attack, patrol:** a red crosshair. It snaps to the unit or building that was clicked and takes its size. The shape differs as well as the color, for players who cannot tell red from green.
- **Plans (Shift held):** thin dashes run along the way of everybody selected, red into a fight, green elsewhere. A dot is a stop, a cross one they fight their way to, a ring around it means that they stay. Rings and corners mark targets. Soldiers who stand together share one line, so an army is as easy to read as one soldier. The dashes have no dark outline: a line is long enough to follow.
- **Placing a building:** the building itself, see-through, in green where it can stand and in red where it cannot, with the same corner marks as a selected one. Over a bunker stand the ring and the soldiers it will make, over a red one the reason; other buildings need no words. The tile a bunker would take already gets its line in the player's color. A red one is drawn in front of the building that is in its way; before, a small building disappeared inside a bunker and only the words were left. What a Builder still has to build stands there the same way in the team color, until it comes and starts. All of this lies above the fog. The 3D look uses the models of the real buildings (`arena/ghosts.ts`, numbers: `ARENA.ghost`), the 2D one its flat pictures.
- **Circles that show a reach** (`src/render/reach.ts`, numbers in `FEEDBACK.reach`, since 2026-12-26): what a nuke hits, how far a turret, a tower or a Howitzer reaches, from where the Builder can do it, the shield of a tower, and who holds the watchtower. One list for both renderers. They lie on the floor, under everybody who stands there, but above the fog. Before, they were painted over the picture: the nuke's red disc took the color out of both armies, just when the player had to tell them apart. A line says where it ends, and a shade inside it which side is meant. Dashes are limits that hit nobody. Only the small open cross where the nuke will land is on top of everything. While the mouse is on the console there is no circle, because a click there does not land on the board.
- **The tile kept free for a Howitzer** has the same line and shade in red, and its words stand on a plate (`FEEDBACK.square`).
- **The places a lesson of the tutorial speaks of** are the same circles and squares on the floor, a little stronger, and a thin ring runs out from each circle every 1.3 seconds so that the eye finds it (`FEEDBACK.reach.lesson` and `.pulse`). Before, they were painted over the picture, with arrows that bobbed.
- **Upgrade:** three arrowheads climb off your bunkers, or off the one building that was upgraded. One at a time per building, because upgrades can be bought in quick succession.

## Checking a change

```
npx vite --port 5199
node tools/arena-shot.cjs http://localhost:5199 out            # every scene
HUD=1 node tools/arena-shot.cjs http://localhost:5199 out opening siege:92 match:420
RENDERER=2d node tools/arena-shot.cjs http://localhost:5199 out board
```

## Measured (2026-12-24, software rendering container)

- Draw calls: 11 to 26 in play-like test scenes and 27 in the scene that shows every building at once. The budget in [performance.md](performance.md) is 30.
- Building life: a building in pieces is drawn in the same call as the whole ones of its type (`rig.ts`), so going up and coming down add no draw calls except for bunkers (2). `node tools/arena-shot.cjs <url> out buildcost` draws every type whole, half built, burning and destroyed at once: 26 draw calls. `bunkerlife` does the same with 16 bunkers: 18.
- Line shimmer: panning in eighths of a pixel at zoom 5.75 to 14 changes floor brightness by about 2 of 255 or less in 99% of the picture. The larger changes sampled were at bunkers.
- Frame rate on a real GPU is **not measured**.

## Wreckage

Burnt pieces are matte and blotched with soot (`ARENA.soot`). Before, steel stayed glossy, and a slab that landed facing the lamp was the brightest thing in the picture. How burnt a piece is travels with its lit slits (`charred` in `arena/pieces.ts`). Do not derive it from `tone`: retired and unfinished buildings are dark too, and must not look burnt.

A wreck has to say what stood there. It keeps part of its owner's paint (`ARENA.collapse.paint`; with more, small buildings looked half alive), what faces up carries a little pale ash (`ARENA.soot.dust`; with more, steel looked like stone), and pieces have a modeled inside: struts behind the walls, recessed panels on the flanks of the ribs, deck plates and rib sockets on the foundation. A building site shows the same foundation.

## Seen from close by

Behind the main menu, in the Collection, in the films of the landing page and in the profile picture of the bunker the camera stands low, and a bunker fills a third of the window or more. The model of a match is made for a building of the size of a thumbnail: flat walls without a seam and a black hole for a door. For these looks (`Camera.shot`) a bunker has a second shape (`arena/bunkerClose.ts`): bolted plates on a dark frame, vents, a small lit room behind the door, and torn steel around its burnt holes. It has the same size and outline, so nothing else has to know. A match never shows it and looks the same to the pixel.

- `ArenaMap.closeUp` switches, and `closer` in `arena/index.ts` lists the layers that have such a shape. It is made when the first copy of a layer is seen from close by, which takes a quarter of a second without a graphics card.
- `refine` (`arena/closeup.ts`) prepares any shape that is made in code: round edges turn with the light while flat faces stay flat, and every corner knows how far it is to the next worn edge. `shade` works out how much of the light from above reaches each corner. The material does the rest (`WORN` in `arena/pieces.ts`, numbers in `ARENA.building.close`): bare steel where the paint is gone, scratches, dirt in the hollows.
- It is one material with a switch in it (`CLOSE`). With a second material the browser would have to compile more at the start of a match.
- The usual shape still throws the shadow (`shadowBy`), which saves half of the cost.
- The other buildings and the watchtower keep their usual shape. It only gets round edges, wear and shade, with `shade(refine(shape))`. A piece that is not in `closer` is drawn as in a match.
- Tried in a match: at the zoom people play at, the detail only makes bunkers darker and busier. It looks better from the closest zoom alone, so matches do not have it.
- Look at it from all sides, whole, closed, with soldiers inside, burning, half built and falling apart. The films of the landing page show most of that.

## The board's edge

The board is one thick slab with cut corners (`ARENA.floor.slab`): a dark frame, a thin lip that is brighter toward the lamp, and below it the side the camera sees. The ground around it fades to black within about 24 units (`ARENA.floor.around`), dithered so the fade has no bands. Nothing stands out there: no scenery is Noah's rule. Shoot it with the `medge` scene.

The mist around the center zone marks a rule, the line nobody can see across, so it must stay visible. It was halved on 2026-12-25 because it had become the largest bright shape on screen, and made narrower and fainter again on 2026-12-26 for the same reason.

**Each tile is a plate of its own:** a little brighter toward the lamp and a little darker at its far side (`ARENA.floor.fall`). The bright edge of one tile meets the dark edge of the next, so the board has depth while its average brightness stays the same.

**A match opens on the player's corner** (`CONTROLS.first`, `cornerView`): both partners get the same view, with both bunkers in it, mirrored for each corner. Look at all eight seats after a change, not only at the bottom left one.
