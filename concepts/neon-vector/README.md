# Neon vector concept scene

A standalone concept render of Zone Control in a "neon vector" style: glowing flat geometric shapes on a near-black grid, with bloom, light trails and particle-heavy explosions. It is a pitch for Noah to compare against the other concept styles. It is **not** game code and nothing in `src/` uses it.

Screenshots, clips and the write-up are in [docs/visuals/concepts/neon-vector/](../../docs/visuals/concepts/neon-vector/README.md).

## Run it

No build step and no dependencies. Open `index.html` in a browser with WebGL2 (any recent Chrome, Edge, Firefox or Safari). Use a local server if your browser blocks `file://` scripts, for example `npx serve concepts/neon-vector`.

- `index.html` plays a looping 13 second take of the battle, including the nuke.
- `index.html?shot=overview` (or `battle`, `nuke`, `stress`) shows one still.
- Add `&hud=0` to hide the HUD mock.

## Files

| File | What it does |
| --- | --- |
| `sim.js` | A tiny deterministic battle sim (seeded), so the frames show real formations, shots and deaths. Stats copied from `src/config.ts` on main. Not the game sim. |
| `render.js` | Raw WebGL2 renderer. One full-screen ground pass, one instanced draw of signed-distance shapes into a half-float target, a 7-level bloom chain, then a tonemap and vignette composite. |
| `scene.js` | Turns the world into draw instances (layers back to front), plus the 2D overlay for "+N" bounty pops and the nuke countdown. |
| `main.js` | Shot presets, the HUD mock, the minimap, the video camera path and the capture API (`window.ZC`). |
| `capture.cjs` | Headless capture of the four stills and the video frames with Playwright. |

## Capture

```
node concepts/neon-vector/capture.cjs stills docs/visuals/concepts/neon-vector
node concepts/neon-vector/capture.cjs video /tmp/frames
ffmpeg -framerate 30 -i /tmp/frames/%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 battle.mp4
```

Headless Chromium uses SwiftShader (software GL), so capture is slow (about 2 seconds per 3200 by 1800 still, about 2 frames per second for 720p video). Those timings say nothing about real GPU performance.
