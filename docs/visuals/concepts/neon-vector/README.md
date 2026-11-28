# Concept: neon vector

One of several concept styles made so Noah can choose the art direction from pictures (see V1 in [../../../DESIGN.md](../../../DESIGN.md)). This is a pitch, not a decision.

**The style in one sentence:** glowing flat geometric pieces on a near-black grid, where every shape is a lit outline, every shot leaves a light streak, and every death is a burst of sparks.

Written 2026-11-28 by the neon vector concept thread. The scene that made these is in [concepts/neon-vector/](../../../../concepts/neon-vector/README.md), written in raw WebGL2 with no art assets. No game code changed.

## Assumptions

- Unit names are Trooper, Striker, Warden, Marksman, Howitzer (the names the project uses now). In `src/config.ts` on main those slots are still Trooper, Raider, Brute, Sniper, Howitzer. Stats were copied from that file.
- Team colors are the colorblind-safe set from [../../../design/visual-style.md](../../../design/visual-style.md) (blue, orange, pink, yellow), not the build's red and green set (open decision V4).
- Rings are squares, because the game measures rings by Chebyshev distance.
- The camera is straight top-down. Flat vector shapes gain nothing from a tilt.
- The HUD is a mock to show the style. Its numbers are plausible, not real.
- The battle comes from a small seeded simulation, so formations, shots, deaths and the nuke are real outcomes, not hand-placed. It is not the game simulation.

## Shots

All stills are 3200 by 1800 (1600 by 900 at 2x), saved as JPEG at quality 92 to keep the repo small.

### Overview: the whole board
![Overview](overview.jpg)
All four rings, 11 bunkers with the shape of the unit each one spawns inside it, crystals, the watchtower, three armies meeting in the center, and a nuke warning marker counting down.

### Battle closeup
![Battle closeup](battle.jpg)
Blue (you) against orange and pink at the watchtower. All five unit types are visible, plus bolts, Marksman tracers, Howitzer shells with their landing rings, kill bursts and gold "+N" bounty pops.

### Nuke moment
![Nuke](nuke.jpg)
About half a second after impact. The shockwave ring ripples the grid as it passes, the blast throws embers, and the ground is scorched black inside the radius. Roughly 75 units died in this blast.

### Stress: 800 units
![800 units](stress.jpg)
Four armies of 200 meeting at the center. 800 were spawned and 769 are still alive in this frame.

### Motion
- [battle.mp4](battle.mp4): a 13 second continuous take at 720p 30 fps. The armies close in, the fight starts, the nuke warning appears, the camera pulls back and the nuke lands.
- [battle.gif](battle.gif): a short looping clip of the same take.

## How it is built

| Element | Technique |
| --- | --- |
| Ground | One full-screen shader: ring tint (lighter toward the center), a 2 unit and 10 unit grid, glowing ring borders with a dashed inner rail, a soft territory tint around each bunker (V3), a faint watermark of each ring's spawn shape, scorch marks |
| Units, bunkers, crystals, effects | One instanced draw call of signed-distance shapes, antialiased in the shader. Each shape has a bright rim, a dim fill, a dark marking and a soft halo |
| Trails | Short fading streaks from each unit's last positions. Strikers get longer trails because speed is their identity |
| Bloom | Half-float target, 7 level downsample and upsample chain with a soft threshold, then a filmic tonemap, vignette, slight chromatic aberration and grain |
| Text | "+N" pops and the nuke countdown on a 2D canvas overlay. HUD in HTML, so text stays sharp |

## Honest tradeoffs

### What works

- **It reads at a glance.** Bright shapes on a dark board give strong contrast, and team color is the whole shape. In the 800 unit shot the four armies and their fronts are obvious.
- **Effects are cheap to make look good.** Glow on black is the best case for shots, deaths and the nuke. The nuke is the loudest thing on screen, as the style guide asks.
- **It teaches without text.** Bunkers show the unit they spawn, each ring's ground carries a faint pattern of that unit, and the nuke marker has a ring that shrinks to zero as the countdown runs out.
- **It is small.** No textures or models. The whole scene is about 75 KB of source.

### What does not work as well

- **Unit types vanish when zoomed out.** At the overview zoom (about 4 pixels per world unit) units are colored dots and you cannot tell a Trooper from a Warden. Silhouettes start to read at about 8 pixels per unit and are clear at 20 or more.
- **Dense fights get noisy.** Overlapping glow blends neighboring teams' colors, and many white muzzle flashes and hit flashes at once read as sparkle rather than information. I toned these down a lot already. A real game would need to cap or merge them.
- **Bloom can smear.** Where two armies touch, the halos merge into one bright band. Lowering the bloom fixes it but makes the style flatter.
- **Crystal colors collide.** Blue crystals are close to the human's blue and red crystals sit near pink and the danger red. Shape and sparkle tell them apart in a still, but this needs a playtest.
- **It can look generic.** Neon grids are a common look. What makes this one Zone Control is the square ring board, the spawn watermarks and the territory tint, so those should stay if this style is picked.

### Performance

I could not measure real GPU cost here. The capture ran on a software renderer (SwiftShader), so its timings mean nothing for players. What I can say:

- **Draw calls are tiny.** One ground pass, one instanced draw for everything else, 14 bloom passes and one composite. That fits the 30 draw call budget in [../../performance.md](../../performance.md).
- **Instance counts are modest.** About 1,500 instances for the 200 unit battle, about 2,500 during the nuke and about 6,400 for 800 units (trails and particles are most of that).
- **The cost is fill rate, as performance.md predicts.** Every halo is a quad larger than its shape, particles are additive, and bloom touches every pixel. On a weak integrated GPU at a high resolution, bloom and the nuke are where frames will drop. The bloom chain here runs from half resolution, which matches the playbook's Medium tier.
- **The ground shader is heavier than it needs to be.** It loops over 16 bunkers and 64 scorch marks for every pixel. In a real build the territory tint and scorch marks should be baked into a low-resolution texture that updates a few times a second.
- **Not yet built:** a Low tier with no bloom pass (halos baked into the shapes instead), and dynamic resolution. Both are described in performance.md.

## What I would check next

1. Run this scene on a real laptop with an integrated GPU and read the frame time at 800 units and during a nuke.
2. Put these screenshots through a color vision deficiency simulator.
3. Try the overview with a minimum on-screen unit size, so types stay readable when zoomed out.
