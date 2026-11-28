# Concept: bright toy diorama

One of several competing art style concepts, made so Noah can choose a direction from pictures. This is a pitch, not a decision: visual decision V1 in [../../../DESIGN.md](../../../DESIGN.md) stays open, and the art direction guide ([../../art-direction.md](../../art-direction.md)) still recommends Night Board until Noah decides.

**The style in one sentence:** the battlefield is a tidy tabletop game board in daylight, with each ring a raised terrace, and the armies are glossy plastic toy soldiers on little dark bases, lit by a warm sun with soft shadows and a tilt-shift "miniature" blur.

The scene is code only (three.js 0.170, no model or texture files) and lives in [`concepts/toy-diorama/`](../../../../concepts/toy-diorama/), separate from the game.

| Overview zoom | Battle closeup |
| --- | --- |
| ![Overview](overview.png) | ![Battle](battle.png) |
| **Nuke moment** | **800-unit stress shot** |
| ![Nuke](nuke.png) | ![Stress](stress.png) |

Motion: [battle.mp4](battle.mp4) (13 s, 1280x720, 30 fps) and [battle.gif](battle.gif) (short loop around the nuke).

## What is in the scene

- The 8 x 8 grid of 25-unit tiles from D29: four tile rings (outer, second, third, the middle 2 x 2) as terraces, one step up per ring, each a different tile color: meadow, sea green, periwinkle, sandstone plaza. A faint watermark of the unit each ring spawns is printed on its tiles.
- The four corner tiles are upgrade bays: a wooden deck with a team-roofed workshop, an anvil, crates and a flag, fenced off from the playfield. The bay has no function in the game yet, so this is only a guess at how it could look. Each player starts on the outer tile next to their bay.
- The board sits in a wooden tray on a table, with a band of low-poly trees outside the playfield. Nothing outside the 200 x 200 field is playable.
- Twelve bunkers (octagonal forts, team color roof, white emblem of the unit they spawn, hp bar). One is damaged: cracked roof and smoke.
- A territory wash of team color on the ground around each bunker (decision V3).
- Supply depots, two sensor towers, a shield tower dome, crystals in the three colors, and the center watchtower, held by Magenta, with its capture ring.
- All five unit types as toys: Trooper (domed puck with a rifle), Striker (notched arrowhead), Warden (chamfered block with a shield plate), Marksman (tall diamond with a long barrel), Howitzer (hex hull on treads). Shapes follow the art direction guide's silhouette table. Names follow the coordinator's brief; the code on `main` still says Raider, Brute and Sniper.
- A small deterministic show sim drives the battle: units walk with a little hop, stop at range and fire, take counter multipliers, die, and get replaced by reinforcements. Damage is scaled down to 32% so a 13 second clip still has a fight in it. It is not the game's sim.
- Effects per weapon: yellow tracers (Trooper), orange pellets (Striker), cyan slugs plus a slow ring (Warden), a thin instant beam (Marksman), arcing shells with smoke trails and dirt bursts (Howitzer). Kills knock the toy over and pop confetti in the loser's color plus a white puff. Your kills float a gold "+N".
- The nuke: a red hazard-striped marker draped over the terraces with a pulsing fill, a toy rocket coming down, a "NUKE INCOMING 3" banner, a red circle on the minimap, then a fireball, shockwaves, cotton-ball smoke and every toy in the radius flung outward.
- A HUD mock in the same toy look: players and bunker counts, clock, minerals, supply, minimap with rings, units, bunkers, the nuke circle and the camera footprint, a selection panel with an icon and count per unit type, and hotkey buttons.

## Honest tradeoffs

**Readability**

- Close and mid zoom read very well. Toys have dark bases and real shadows, so a blob of 100 units still separates into pieces, and the five shapes are distinct.
- At the full-map zoom the units are about 4 to 6 screen pixels. Armies read as colored smears and you cannot tell types apart. That is true of any style at that zoom, but daylight makes it worse than dark ground, because a light board has less contrast. The art direction guide already flagged this risk.
- Yellow is the weakest team. Its side faces go olive in shade and it sits close to the sandstone center plaza. Orange on the plaza is also weaker than on green. If this style wins, I would make the center plaza a cooler stone, or drop yellow for another team color, and run a color vision simulation (V4 is still open).
- The territory wash muddies where two teams overlap (yellow on teal reads as olive). It needs a sharper edge or a pattern instead of a soft gradient.
- The tilt-shift blur sells "miniature" in screenshots but blurs the top and bottom of the screen, which is where the player needs to look in an RTS. In the game it should be off or very light during play, and used for menus, replays and trailers.
- Kill effects stay small, but a big fight produces many white puffs and rings at once, which hides the front line for a moment. The nuke is the loudest thing on screen, as it should be.
- The scene was first built on the older ring sizes (100, 70, 45, 20). The map moved to the tile grid while this was in progress, so the scene was updated and everything re-rendered; the old renders are not in the repo.
- Terraces make the rings obvious, but the steps are 0.8 units tall, so a tall unit standing near a step can be partly hidden by it from this camera.

**Performance** (measured counts from `renderer.info` in headless Chromium; frame times are not measured, see below)

| Shot | Live units | Draw calls | Triangles |
| --- | --- | --- | --- |
| Battle closeup | 223 | 236 | 138k |
| Nuke moment | 104 | 318 | 171k |
| Overview | 215 | 788 | 154k |
| Stress | 771 | 440 | 294k |

These include the shadow pass and post passes. Units are instanced (one draw call per unit type), so 800 units cost about the same number of calls as 200. The call count comes from static scenery: every bunker, crystal, curb, tower and bay prop is its own mesh in this concept. The playbook's budget is 30 draw calls ([../../performance.md](../../performance.md)); merging the static board into a few meshes would get close to it, but that work was not done here.

The expensive parts of this look are the 4096 shadow map, MSAA, bloom and the two blur passes. On a mid-range laptop I expect the full look to hold 60 fps at 1080p only after the scenery is merged and the shadow map is reduced to 2048, and I expect it to struggle at high DPI. I could not measure this: the capture ran on a software GPU (SwiftShader) at about 2 seconds a frame, which says nothing about real hardware. The first job if this style is chosen is a frame time test on a real laptop.

**Cost to build**

Higher than Night Board. Daylight needs a believable sun, shadows and ground that is not flat green, and a toy look needs gloss, bevels and small details to carry it. Everything here is still made in code, and the scene file is about 1,300 lines.

## Reproduce

```
cd concepts/toy-diorama
npm install
node tools/capture.mjs stills out                 # four PNGs at 3200x1800
node tools/capture.mjs video out/frames 390        # 13 s of frames at 1280x720
ffmpeg -framerate 30 -i out/frames/f%04d.png -c:v libx264 -pix_fmt yuv420p -crf 20 battle.mp4
```

Open `index.html?shot=battle` (or overview, nuke, stress) through any static server to see a still in a browser. Add `&hud=0` to hide the HUD.
