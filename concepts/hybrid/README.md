# Hybrid concept scene

A standalone three.js scene for the hybrid art direction (Night Board base, thin neon-style team rims, diorama depth and shadows, a dim holo layer) with a HUD that follows Zone Control's own layout. It is a pitch, not game code: nothing here is imported by the game. It started as a copy of `concepts/night-board/`.

Pictures, the MP4 and the GIF, plus the design notes and honest tradeoffs, are in [docs/visuals/concepts/hybrid/](../../docs/visuals/concepts/hybrid/).

## Run it

```sh
cd concepts/hybrid
npm install          # only dependency: three (pinned)
npm run serve        # then open http://localhost:5174
```

Drag to pan, wheel to zoom. Keys 1 to 6 jump to the staged shots (overview, battle, nuke, impact, 800 units, HUD). R restarts.

Re-render (needs Playwright with Chromium, ffmpeg, and Python with Pillow for the title bars):

```sh
node capture.mjs stills         # 6 shots at 3200 x 1800, labeled copies and the HUD close-up
node capture.mjs video          # 14 s clip and GIF
```

## Files

- `src/scenario.js`: the game's 8 x 8 tile map with corner bays, bunkers, crystals and the staged battles.
- `src/shapes.js`: every piece generated in code. Each unit carries three parts in one draw call: the body, an inverted shell the shader turns into a fixed-pixel rim, and a copy the shader flattens into a shadow.
- `src/materials.js`: piece shader, the tile board shader (per-ring surface materials, bevel lighting, territory, scorches, static shadow lookup), the holo nuke target.
- `src/holo.js`: the projected holo layer, drawn once into one texture.
- `src/world.js`: scene assembly, tile pieces and frame, static shadow map, instanced pools, effects, post, and the HUD's 3D unit preview.
- `src/hud.js`: the HUD (bottom console, minimap, control-group tabs, selection panel, preview slot, 5 x 3 hotkey grid, resources, scoreboard).
- `src/sim.js`: a tiny visual battle simulation (not the game's).
