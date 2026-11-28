# Night Board: rendered concept

Rendered on 2026-11-28 from the standalone scene in [`concepts/night-board/`](../../../../concepts/night-board/README.md) (three.js, every shape built in code, no art files). It renders the direction recommended in [../../art-direction.md](../../art-direction.md): chunky low-poly game pieces with team color tops and soft shadows on a dark board, with glow only for effects, crystals, ring borders and warnings.

This is a pitch for open decision V1. It also shows V2 (fixed 60 degree tilt), V3 (territory tint near bunkers) and V4 (blue, orange, pink, yellow team colors) as proposed, not decided.

| File | What it shows |
| --- | --- |
| `overview.png` | The whole board mid game: four square zone rings, 23 bunkers with spawn emblems, crystals, the watchtower held by pink, a 200-unit fight and a nuke warning |
| `battle.png` | Close on the blue vs orange front with pink on the flank: all five unit types, shots, Marksman lines, Howitzer shells with target circles, death shards, "+N" pops, the selection card |
| `nuke.png` | One second before impact: red warning disc, shrinking timer ring, beam, numeral, alert banner |
| `impact.png` | 0.4 s after impact: faceted fireball, shock rings, embers, glowing crater cracks, units thrown outward as shards |
| `stress.png` | About 800 units from four players colliding in the centre, plus a nuke warning |
| `battle.mp4` | 14 s, 1280x720, 30 fps: the push, the nuke warning, the impact and the aftermath |
| `battle.gif` | 6 s loop of the nuke moment, 720 wide, 15 fps, 7.5 MB |

## Measured, and what it does not tell us

- Draw calls per frame: about 70 including post-processing (bloom alone is roughly 20 of them); about 47,000 triangles with 800 units. That is above the 30-call budget in [../../performance.md](../../performance.md); merging the static structures and the ring lines into one mesh each would cut most of the gap. [Measured with three.js renderer stats]
- Frame time was only measured with SwiftShader (software WebGL) in a headless container, so it says nothing about real hardware. Real-GPU timing at 800 units is still untested.
- The battle simulation here is a visual stand-in, not the game's simulation.

## Known gaps

Fog of war, health bars, the far zoom tier, the start screen and colorblind checks are not shown. Unit names follow the current naming (Trooper, Striker, Warden, Marksman, Howitzer); the code on `main` still says Raider, Brute and Sniper for the middle three.
