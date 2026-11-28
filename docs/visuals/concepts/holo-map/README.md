# Concept: sci-fi holo-map

One of four concept art directions Noah asked for on 2026-11-28 so he can choose the art style from pictures. This one is a war-room tactical table: metallic low-poly pieces on a panelled metal plate, cool rim light, and a holographic overlay for the zones, rally lines and warnings.

Everything here is real-time three.js rendered headlessly, not painted. The source is in [`concepts/holo-map/`](../../../../concepts/holo-map/), separate from the game code. Nothing in `src/` changed.

## The pictures

| Shot | File |
| --- | --- |
| Whole table, mid-game, nuke warning live | ![overview](overview.jpg) |
| Battle closeup, about 200 units from three teams | ![battle](battle.jpg) |
| Nuke warning, one second left | ![nuke](nuke.jpg) |
| Nuke impact, 0.4 s after it lands | ![impact](nukeimpact.jpg) |
| Stress shot, 815 units from four teams | ![stress](stress.jpg) |

Motion: [battle.mp4](battle.mp4) (14 s, 1280x720, 30 fps, 4.9 MB) and [battle.gif](battle.gif) (4.6 s loop of the nuke, 640 px, 4.7 MB).

## What the style is

- **Board.** A gunmetal plate of 10-unit tiles with grooves, sub-panels, rivets, vents and wear, drawn into a canvas texture with a bump map. The four rings are tinted slate, teal, indigo and plum, bordered by glowing holo lines (blue, teal, violet, amber) with tick marks. A faint cyan tactical grid sits on top.
- **Teaching on the board.** Each ring carries its spawn unit's silhouette and name ("TROOPERS / ZONE 1") in the corners, so ring-to-unit is readable without a tutorial. Ground near each bunker takes a soft wash of the owner's color (proposal V3).
- **Table.** A chamfered metal bezel with lettered and numbered coordinates, sector plates and status lights, plus a faint projection wall at the map edge and a slow radar sweep. This is what sells "commanding from a war room" in the overview.
- **Pieces.** The unit shapes from the art direction guide (8-sided puck, notched arrowhead, cut-corner block, tall spike, hex tank), as gunmetal hulls with team-colored top plates. Lighting is one cool-white key, a strong cyan rim from behind, and an environment map so metal edges catch light.
- **Glow is rationed.** Only holo lines, projectiles, kill bursts, crystals, bunker slits, the tower beacon and the nuke glow. Unit bodies are kept under the bloom threshold.
- **Nuke.** A red holo disc with a rotating dashed rim, a ring that shrinks to the center over the 3 seconds, a big numeral, a vertical beam, a red targeting line from the builder, and a HUD banner. The impact is a short flash, an orange fireball, a shock ring and one "+184" for the whole blast instead of dozens of "+2"s.
- **HUD mock.** Angled glass panels with hairline borders: roster, clock, minerals and supply, minimap, army panel with silhouettes and counts, and hotkey keycaps (1 Army, 2 Bunkers, 3 Builder, 4 Upgrades, A attack-move).

## Honest tradeoffs

**Readability.** [Judgment, from looking at these stills, not from a playtest]

- Good: team ownership reads from the top plates even at full zoom out, the rings read instantly in the overview, and the nuke warning is the loudest thing on screen, as the style guide wants.
- Risk: there is a lot of light. Ring lines, territory washes, selection rings, the radar sweep and bloom all compete. The blue player's selected army can look pale and glowy in the closeup. If Noah picks this style, the first job is to cut overlay brightness by a third and test again.
- Risk: the metal hulls are grey on every team, so on the smallest units the team color is only the top plate. It reads in these shots, but it is the thing to check in the color vision test.
- The nuke impact still blooms hard for a few frames. It reads as a big event, but it hides the units under it for about half a second.

**Performance.** Measured counts come from three.js `renderer.info` for one frame, including post-processing. Speed was not measured, because this ran on a software renderer (SwiftShader) with no GPU, where timing says nothing about a laptop.

| Scene | Units | Draw calls | Triangles |
| --- | --- | --- | --- |
| Battle closeup | 207 | 100 | 65,000 |
| Overview | 207 | 179 | 70,000 |
| Stress | 815 | 158 | 243,000 |

Against [performance.md](../../performance.md):

- Draw calls are 3 to 6 times the 30-call target and above the 100 hard limit in two shots. Most are fixable: bunkers are separate meshes (5 each), bloom adds about 10 passes, and the shadow pass draws every unit again. Instancing bunkers and merging post passes should bring it near 40. That is an estimate.
- Triangles are about 250 per unit, above the guide's 30 to 150, because the extruded pieces have chamfers. Cutting the chamfers roughly halves it, at some cost to the metal look.
- It uses `MeshStandardMaterial`, a 4096 real shadow map, MSAA on a half-float target, and a 4096 ground texture. performance.md advises against each of these on integrated GPUs. My guess is that the look survives switching to Lambert, blob shadows and a 2048 texture, but I have not checked.
- Net: this style is the most expensive of the realistic options. I would expect it to need a quality tier on integrated laptops, but that is unmeasured.

## Choices and assumptions

- Unit names follow the code on `main` (Trooper, Raider, Brute, Sniper, Howitzer). The brief named Striker, Warden and Marksman, but those do not appear in the code or docs.
- Team colors are the colorblind-safe set from visual-style.md (blue, orange, pink, yellow), not the build's current set (V4).
- The camera is tilted about 50 to 60 degrees (V2). Straight down would hide the metal sides that make this style.
- The fight comes from a small display-only simulation in `concepts/holo-map/src/sim.js`. It is slowed down and its damage is scaled so the clip tells a story. It is not the game simulation and says nothing about balance.
- Nothing is copied from any existing game: the shapes, HUD, colors and wording ("STRIKE INBOUND") are original.

## How to reproduce

```
cd concepts/holo-map
npm install
npm run dev            # open /?shot=battle (also overview, nuke, nukeimpact, stress, video; add &play=1 to animate, &hud=0 to hide the HUD)
npm run shots          # rerenders everything into this folder (needs Playwright's Chromium and ffmpeg)
```
