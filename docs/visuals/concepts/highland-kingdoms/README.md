# Highland Kingdoms (concept)

A fantasy art direction pitch for Zone Control, rendered in real time with three.js. Not a decision: V1 to V4 stay open. Scene code is in `concepts/highland-kingdoms/` at the repo root. No game code changed.

| Shot | File |
| --- | --- |
| Overview | [overview.jpg](overview.jpg) |
| Battle closeup | [battle.jpg](battle.jpg) |
| Stone circle fight | [center.jpg](center.jpg) |
| Ring boundary detail | [boundary.jpg](boundary.jpg) |
| 800 units | [stress.jpg](stress.jpg) |
| 14 s clip, 1280 x 720 | [battle.mp4](battle.mp4) |
| 4 s loop, 560 px | [battle.gif](battle.gif) |

Stills are 3200 x 1800. The label at the top is burned in; there is no HUD on purpose.

## The idea

The rings mean something: the closer to the center, the older the land and the stronger the archer.

| Ring | Land | Keep trains |
| --- | --- | --- |
| 0 (outer) | Meadow: light, dry grass, wildflower drifts, loose stones | Slingers (leather cap, raised sling) |
| 1 | Forest edge: darker, cooler grass, tree clusters on tile corners, leaf litter | Shortbows (hood, quiver) |
| 2 | Old ruins: olive grass with flagstone patches, broken columns and walls on tile edges | Longbows (kettle hat, a bow taller than the archer) |
| 3 (center 2 x 2) | Ancient stone circle: paving in rings, 14 standing stones, three lintels, an altar | Arcane archers (tall team-colored hood, glowing rune bow, floating crystal) |
| Corner bays | Workshop plots: plank deck, fence, workbench, hoist, crates, archery butts, owner banner | |

The siege unit is a **ballista** (the Howitzer's role): a wide wheeled frame with a team-colored mantlet and pennant, and a heavy bolt with splash. Bunkers are **keeps**: round stone towers with a team-colored roof, banner and plinth ring.

## How it follows Noah's notes

- **Board pieces like Catan.** Each of the 60 tiles is its own beveled wooden slab with a painted top. A narrow felt gap separates pieces, each top darkens slightly toward its edge, and the board steps up 0.35 units per ring, so every ring boundary shows a carved wooden edge. The board sits in a walnut frame on a dark table.
- **Muted, natural colors.** Grass, stone and wood are low in saturation. Team colors (the colorblind-safe blue, orange, pink, yellow set) are the most saturated thing on screen, on cloth, roofs, banners and miniature-style bases.
- **No lights everywhere.** One warm sun and a sky fill, no point lights, no bloom. Glow is kept for arrows in flight (a faint warm streak), arcane bows, bolts and hit flashes, and the faint rune ring on the altar.
- **Readable at RTS zoom.** Every unit stands on a dark base with a team-colored rim, like a tabletop miniature. Tiers differ by silhouette: hat shape and bow size. A faint team-colored rim light helps where units overlap.
- **Health bars.** Small, team-tinted, shown only on damaged units. Keeps always show one.

## Performance (honest version)

Measured from `renderer.info` in headless Chromium with SwiftShader (software rendering, no GPU), so the frame rate here means nothing for a real laptop. Draw calls and instance counts do transfer.

| Shot | Draw calls (incl. shadow pass) | Triangles | Units drawn | Arrows | Effect sprites | Health bars |
| --- | --- | --- | --- | --- | --- | --- |
| Battle (about 215 alive) | 28 | 0.77 M | 229 | 105 | 143 | 37 |
| 800 units (757 alive) | 30 | 1.38 M | 807 | 262 | 387 | 60 |

- Draw calls do not grow with unit count. Each unit type is one `InstancedMesh` (5 total), keeps are one, arrows one, sling stones one, and the effects are three instanced layers (glow, dust, streaks) plus one for health bars. The board is one instanced mesh for all 60 tiles plus one for the frame; all scenery (trees, ruins, stones, workshop props, rubble) is merged into one mesh.
- Triangles are the real cost: about 27,500 instanced grass tufts (7 blades each, about 190,000 triangles) and the shadow pass drawing everything twice. On a weak integrated GPU, the first things to cut are grass density, the 4096 shadow map, and per-unit triangle counts (an archer is about 450 to 600 triangles, a ballista about 650; a level of detail swap at overview zoom would help).
- Not measured: real GPU frame time. That needs the benchmark page on Noah's laptop.

## Caveats

- The battle is a small display-only simulation (`sim.js`): keeps spawn the archer of their ring, bow units loose in team volleys, about 28% of arrows miss and stick in the turf. It is not the game's simulation and says nothing about balance.
- Unit sizes are about 1.5 times the game's collision radius so the art reads; the game would need a matching decision.
- Ring heights (stepping up toward the center) are a visual idea only. Units float slightly as they cross a tile gap.
- The camera is a 30 degree perspective camera, not the game's orthographic tilt.
- A sibling thread is doing an environment-only grass study (`concepts/fantasy-grass/`); it had not landed when this was built, so this scene has its own grass.
