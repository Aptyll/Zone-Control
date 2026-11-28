# Night Board concept scene

A standalone three.js scene that renders the "Night Board" art direction from [docs/visuals/art-direction.md](../../docs/visuals/art-direction.md) so Noah can judge it from pictures and motion instead of a document. It is a pitch, not game code: nothing here is imported by the game, and the game build does not depend on it.

Screenshots, the MP4 and the GIF live in [docs/visuals/concepts/night-board/](../../docs/visuals/concepts/night-board/).

## Run it

```sh
cd concepts/night-board
npm install          # only dependency: three (pinned)
npm run serve        # then open http://localhost:5174
```

Drag to pan, wheel to zoom. Keys 1 to 5 jump to the staged shots (overview, battle, nuke warning, nuke impact, 800 units). R restarts.

Re-render the stills, the clip and a rough timing check (needs Playwright with Chromium, and ffmpeg):

```sh
node capture.mjs all            # or: stills | video | perf
```

## What is in it

- `src/shapes.js`: every piece is generated in code (no model files). Trooper puck, Striker wedge, Warden block, Marksman spike, Howitzer hull plus turning turret, Builder, octagonal bunker with the spawn emblem on its roof, watchtower, gem crystals, death shards.
- `src/materials.js`: the piece shader applies the art bible's rules literally (top faces 85 to 100% of team color, sides about 42%, light-edge bevels, black markings), plus the ground shader (ring tints, facets, territory tint, scorch marks, glow pools), blob shadows, and the nuke warning disc.
- `src/sim.js`: a tiny visual battle simulation so the clip has real motion. It is not the game's simulation and is not balanced; damage is scaled down so a 15 second clip stays readable.
- `src/world.js`: scene assembly, instanced pools, particles, the nuke sequence, bloom on effects only.
- `src/hud.js`: HUD mock (minerals, supply, clock, players, minimap, selection card, command card, nuke alert).

## Assumptions

- Unit names follow the project's current naming (Trooper, Striker, Warden, Marksman, Howitzer). The code on `main` still says Raider, Brute and Sniper for the middle three; the shapes map one to one.
- Team colors are the art bible's proposed set (blue, orange, pink, yellow), which is open decision V4. The game currently uses blue, red, yellow, green.
- The camera uses the fixed 60 degree tilt from open decision V2, and the ground shows the territory tint from open decision V3. Both are proposals.
- Fog of war, health bars, health-based bunker emblems and the far zoom tier are not shown.
