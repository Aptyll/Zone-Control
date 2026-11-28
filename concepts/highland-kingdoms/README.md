# Highland Kingdoms concept scene

Standalone three.js scene for the "Highland Kingdoms" fantasy art direction pitch. Not game code: it has its own small display-only battle simulation and does not import `src/`.

Renders, stills, MP4, GIF and notes: [docs/visuals/concepts/highland-kingdoms/](../../docs/visuals/concepts/highland-kingdoms/README.md).

```
npm install
npx vite                      # then open /?shot=battle&play=1 (shots: overview, battle, center, boundary, stress, video)
node render.mjs shots         # 5 labeled stills at 3200 x 1800
node render.mjs video         # 14 s MP4 at 1280 x 720 plus a GIF
SCALE=1 PREVIEW=1 node render.mjs shots battle   # fast preview of one shot
```

Files: `data.js` (map, rings, palette, unit stats), `models.js` (every shape, built in code), `board.js` (tiles, grass, scenery), `scene.js` (renderer, instanced units, projectiles), `fx.js` (sprite, streak and health bar layers), `sim.js` (the battle).
