# Concept: Starforged

A concept art direction rendered on 2026-11-28 after Noah's notes on the first four concepts. Starforged aims for painterly stylized sci-fi: clean, chunky, heroic shapes with the light painted into the materials, a muted board and team colors that carry the contrast. Everything is original (shapes, palette, board art, wording), and nothing is taken from any existing game.

Everything here is real-time three.js, rendered headlessly. It was not painted by hand. The source is in [`concepts/starforged/`](../../../../concepts/starforged/), separate from the game code. Nothing in `src/` changed.

## The pictures

All stills are 3200x1800 with the concept and shot name burned in at the top. There is no HUD, and health bars show on damaged units and on every bunker.

| Shot | File |
| --- | --- |
| Overview: the whole 8x8 board, mid-game, a three-way battle plus a fight at the relic | ![overview](overview.jpg) |
| Battle closeup: about 200 units from three teams on the plating and tech deck boundary | ![battle](battle.jpg) |
| Center relic fight: orange and pink contest the relic | ![relic](relic.jpg) |
| Ring boundary detail: outpost ground, industrial plating and tech deck meeting, with two bunkers | ![boundary](boundary.jpg) |
| Stress: about 800 units from four teams at the relic | ![stress](stress.jpg) |

Motion: [battle.mp4](battle.mp4) (14 s, 1280x720, 30 fps). The camera drifts from the main battle toward the relic. [battle.gif](battle.gif) is a 4 s loop at 560 px (both files are about 4.2 MB).

## What the style is

- **Board.** This is the real map: 8x8 tiles of 25 units, with the corner tiles cut out as upgrade bays. Every tile is its own raised slab with a sloped bevel. The key light catches the top-left bevels and the bottom-right ones fall into shadow, and dark gaps separate the pieces. That is the Catan idea: one consistent material, with pieces that read as pieces. Inner rings stand a little higher (0.35 units per ring), so the board steps up toward the center.
- **Rings get more advanced toward the center.** The rings differ in hue and surface pattern, and the saturation stays low:
  1. Outer ring is outpost ground: khaki dust, pebbles, dry scrub, vehicle tracks and rocks.
  2. Second ring is industrial plating: welded plates, rivets, worn hazard edging, stenciled sector codes (B6, C2 and so on), crates and fuel drums.
  3. Third ring is the tech deck: inset teal panels in three layouts rotated per tile, vents, sockets and sensor pylons.
  4. The center is relic stone: dark violet flagstones with gold inlay rings around the relic and thin energy cracks.
- **Bays are hangar pads.** Each is a sunken pad with a hazard border, a landing circle, chevrons pointing into the board, the owner's color on the corner brackets, and an arched hangar with a control hut.
- **Painted light.** The tile tops are painted into one 4096 px canvas atlas with brush strokes, value clouds and baked top-left light. The units and bunkers use a custom shader with no physically based lighting: a soft two-tone split between a warm lit side and a cool shadow side, a dark-feet to bright-shoulders gradient on every piece, and a thin rim in the team color. A soft light pool brightens the board toward the center.
- **Units.** All are original designs, built from chamfered blocks so the edges catch the highlight. The Trooper is a rifleman with a team helmet and pauldrons. The Raider is lean, with twin jump jets and pistols. The Brute has huge team pauldrons, a rotary arm cannon and a shield. The Sniper is tall, with a cloak, a sensor visor and a long rifle. The Howitzer is a tracked tank with a team turret and a long barrel. Armor is a warm grey on every team, and team paint goes on the parts the camera sees from above.
- **Bunkers** are forward bases: an armored octagonal blockhouse on a pad, with a team band, armor plates, firing slits, a command dome, barricades and a comms mast with a small team beacon.
- **Glow is rationed.** Only shots (tracers, sniper beams, muzzle flashes, shell blasts), kill bursts and relic energy glow. Visors and small lights stay under the bloom threshold, so a crowd of 800 does not sparkle. No nuke is shown, since it was not in the shot list.

## Honest tradeoffs

**Readability.** These are my judgments from looking at the stills, not results from a playtest.

- Good: team ownership reads clearly in the closeups, the relic fight and the stress shot. All four rings and the bays read as separate pieces in the overview, and the board looks like a board.
- Risk: in the full-board overview, units are only a few pixels. Fights read as colored clusters, not as unit types. That comes from the map's scale (200 units across one screen), so the overview is for reading territory, not units.
- Risk: the Brute and the Howitzer hull are mostly grey armor. In a dense melee they blend more than the infantry, whose helmets are team colored. Painting more of their top surfaces would fix it.
- Risk: hit flashes briefly turn units pale. In stills a few pink units look whitish. This is tunable (the `flash` mix in `scene.js`).
- The outer ring is the warmest color on the board, and it sits nearest the yellow team. It reads fine here, but it belongs in a color vision check.
- The look is closer to a "clean stylized" read than to true hand-painted textures. Real hand-painted unit textures would push it further toward the League end, at the cost of art time.

**Performance.** Counts come from three.js `renderer.info` for one frame, including post-processing (bloom and a grade pass). Speed was not measured, because this ran on a software renderer (SwiftShader) with no GPU. Timing there says nothing about a laptop.

| Shot | Units | Draw calls | Triangles |
| --- | --- | --- | --- |
| Overview / battle / relic / boundary | about 275 | 35 to 38 | about 170,000 |
| Stress | about 800 | 38 | about 430,000 |

Against [performance.md](../../performance.md):

- Draw calls stay flat as units grow, because everything is instanced: one draw per unit type, plus one each for bunkers, hangars, each prop type, shadows, decals, sprites, tracers and health bars. About 25 draws are scene and the rest are post. That is near the 30-call target and well under the 100 limit.
- Triangles are high: 400 to 700 per unit, against the guide's 30 to 150. Small parts are plain boxes, but the big chamfered plates cost 44 triangles each. A far LOD (about 120 triangles, plain boxes, no small parts) for zoomed-out views would bring 800 units under 150,000. That is an estimate.
- Materials are cheap custom shaders (no `MeshStandardMaterial`, no shadow maps; shadows are soft blobs). The ground is one 4096 atlas plus one 2048 glow texture. On integrated GPUs, I would expect the triangle count and full-resolution bloom to cost the most, but that is unmeasured.

## Choices and assumptions

- Unit names follow the code on `main` (Trooper, Raider, Brute, Sniper, Howitzer).
- Team colors are the colorblind-safe hues from visual-style.md (blue, orange, pink, yellow), slightly desaturated so they read as paint and not neon.
- The camera tilts about 40 to 64 degrees (V2 is still open).
- Bunker positions follow the game's rules: each bunker sits inside one tile, and starts rotate a quarter turn per player from tile [1,7].
- The fight comes from a small display-only simulation in `concepts/starforged/src/sim.js`, adapted from the holo-map concept. It is slowed down and its damage is scaled so the clip tells a story. It is not the game simulation and says nothing about balance.

## How to reproduce

```
cd concepts/starforged
npm install
npm run dev            # open /?shot=battle (also overview, relic, boundary, stress, video; &play=1 animates, &label=0 hides the label)
npm run shots          # re-renders everything into this folder (needs Playwright's Chromium and ffmpeg)
```
