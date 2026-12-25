# Rendering tech: which renderer Zone Control should use

Written 2026-11-28 for Noah's question: "choose either low poly by ourselves with WebGL, or three.js, or something." Tags are explained in [../DESIGN.md](../DESIGN.md).

## Status: decided and built

Noah chose three.js on 2026-11-28 (decision V5). The renderer is in the game and is the default.

- **Where it lives.** `src/render/view.ts` holds the `WorldView` interface and picks the renderer. `src/render/three/` holds the three.js renderer. The Canvas 2D renderer is unchanged in `src/render/renderer.ts`. The game picks it by itself when the browser has no GPU-accelerated WebGL2 (missing, or a software rasterizer such as SwiftShader). `?renderer=2d` and `?renderer=three` force one or the other.
- **To change the art style:** the board, light, fog and buildings are in `src/render/three/arena/style.ts` (see [arena.md](arena.md)), the unit models in `src/render/three/forge/units/style.ts`, and camera tilt, sizes and effect strengths in `src/render/three/style.ts`. `src/render/three/models.ts` holds simple stand-in units, used only until the real models have loaded. Colors still come from `src/render/palette.ts` and `PLAYER_COLORS` in config.
- **How it is put together.** WebGL draws the board, structures, units, shadows, fog, particles, tracers and health bars. Each of those is one instanced draw call, about 20 in total. A transparent Canvas 2D layer on top reuses the original `Renderer` for text and dashed-line overlays (nuke warning, build placement, builder plans, order markers, floating numbers, selection box). That layer is squashed vertically to lie on the tilted ground, so an overlay added to `Renderer` shows up in both renderers. If you add a new world object (a new structure type, a new unit), add it to `threeView.ts` and `arena/pieces.ts` as well as `renderer.ts`.
- **Input needs no special cases.** The camera is orthographic, so screen-to-world stays linear. `Camera.ky` carries the tilt, and all input goes through `Camera.wx` and `Camera.wy` as before. `tests/camera.test.ts` covers this.
- **One picture from low down.** The scene behind the main menu uses a perspective camera instead (`Camera.shot`, drawn with `lens` in `threeView.ts`). The floor shader then works out line widths per pixel and sinks into the haze at the horizon, the floor ends with the board, and around it stands a background ([backgrounds.md](backgrounds.md)). Nothing can be clicked while it is on, because the screen-to-world math above does not hold.
- **The map comes from the simulation.** The board shader reads `MAP.tiles`, `MAP.bayTiles` and `TILE`. The unit symbols come from `src/render/symbols.ts`, so both renderers show the same markings.
- **Not done yet:** bloom, and any measurement on a real GPU. In the test container the browser renders in software, so only script time is known: about 1.7 ms per frame for rendering at roughly 530 units, close to the Canvas 2D renderer's 1.6 ms in the same test. [Measured 2026-11-28, software rendering, so GPU cost unknown]
- **Capture either renderer** with `npm run capture -- --renderer 2d` or without the flag for three.js.
- **`tools/perf800.cjs` in a container without a GPU** measures the Canvas 2D renderer, because the game falls back to it there. Forcing three.js in the same container gave 7 fps of software rasterizing with about 1.6 ms of rendering script time per frame at 650 to 690 units. That fps number is not a prediction for real hardware in either direction. **The 800 units at 60 fps target still has to be confirmed for three.js on a real laptop.**

The sections below are the original comparison, kept as the record of why.

## Recommendation

**Move the game's world rendering to three.js (WebGL2 renderer), with units drawn as instanced low-poly meshes. Keep the HUD in HTML and keep the Canvas 2D renderer as a fallback until the new one has caught up.** [Judgment, backed by the measurements below]

Why this one:

1. **It is the only option that gives real low-poly 3D without building an engine.** Lighting, a tilted camera, depth sorting, instancing, bloom, and model loading all exist and are documented. Raw WebGL2 can do all of it, but every one of those has to be written and maintained by us.
2. **It matches the art direction guide.** [art-direction.md](art-direction.md) recommends "Night Board": low-poly pieces under one light with a fixed tilted camera and bloom on effects (its Step B). That needs exactly what three.js provides. three.js can also draw a flat top-down look with the same code path, so decision V1 can still go either way.
3. **800 units is a small load for it.** Five instanced draw calls cover every unit. Script cost was 0.4 ms per frame at 800 units and 0.8 ms at 5,000 [Measured, see caveats]. A 60 fps frame has 16.7 ms.
4. **The cost is acceptable.** About 137 KB gzipped added to the download [Measured]. That is the price of roughly one medium image.
5. **It has a path to WebGPU later** through its second renderer, without us rewriting scene code. We do not need WebGPU now.

What would change this recommendation:

- **If Noah decides (V1) that the game stays strictly flat 2D**, PixiJS is the better fit: its drawing model is closest to the current Canvas 2D code, so the swap is the smallest. three.js would still work, it would just be more tool than needed.
- **If Noah's laptop numbers from the benchmark page disagree with the reasoning here**, trust the laptop. See "What I could not measure".

## Assumptions

- The benchmarks were run before the game code reached `main`, so they use a stand-in simulation, not the real game. The swap plan below was written afterwards against the real renderer at commit `4571dbf`.
- Targets are from the spec: 800 units at 60 fps on a mid-range laptop, fog of war, nuke and particle effects, fixed top-down or slightly tilted camera.
- "Mid-range laptop" is taken to mean integrated graphics from the last five or so years. Noah has not named a specific machine.
- Agents write most of the code. That lowers the cost of boilerplate but not the cost of debugging graphics bugs nobody can see in a headless test.

## The options compared

| Option | Look it can reach | 800 units at 60 fps | Added download (min + gzip) | Effort to build | Effort to swap in |
| --- | --- | --- | --- | --- | --- |
| Stay on Canvas 2D | Flat shapes. Glow only through pre-drawn sprites. No shaders, so no bloom, no heat distortion on the nuke, no lighting. | Yes, with sprites [Measured script cost 0.9 ms]. Little headroom for heavy particles. | 0 | None | None |
| PixiJS 8 | Polished 2D: sprites, additive glow, bloom and other filters, very large particle counts. No 3D. | Yes, easily [Measured 0.4 ms] | about 158 KB with the default import | Low | Low. Sprites and shapes map closely to Canvas 2D calls. |
| **three.js** | **Low-poly 3D or flat 2D. Lighting, tilt, bloom, shader effects.** | **Yes, easily [Measured 0.4 ms]** | **about 137 KB** | **Medium** | **Medium. About 1,100 lines of drawing code to re-create, plus a new camera mapping. Details below.** |
| Raw WebGL2, our own renderer | Anything, in principle | Yes, the fastest [Measured 0.1 ms] | about 2 KB | High. Batching, shader management, post-processing, context loss, and debugging tools are all ours to write. | High |
| Babylon.js | Same class as three.js, with more built in (physics, GUI, inspector) | Yes [not benchmarked] | about 350 KB for a minimal scene | Medium | Medium |
| WebGPU directly | Anything | Yes | small | Highest. Newer API, and a WebGL2 fallback is still needed for older browsers. | High |

Notes on the rows:

- **Raw WebGL2 was the fastest and smallest, and I still do not recommend it.** At 800 units every GPU option is far inside the budget, so the speed gap buys nothing the player can see. What it costs is weeks of engine work that produces no visuals. If Noah wants to own the renderer for its own sake, the benchmark shows one technique worth keeping in any case: drawing each unit as one quad whose shape and glow are computed in the shader. That can live inside three.js as a custom material.
- **Babylon.js** is a capable engine, but its extra size pays for features this game does not use. [Judgment]
- **WebGPU** was available in the test browser, and to my knowledge it ships in current Chrome, Edge, Safari, and Firefox on at least some platforms. I did not verify coverage for this doc. Nothing in the spec needs it: its advantages show up at tens of thousands of objects or with compute shaders. three.js with its WebGPU renderer bundled measured about 222 KB.
- **PixiJS size** is for a plain `import from 'pixi.js'`. It can likely be trimmed with selective imports. I did not test that.

## Measurements

Method: the same fake simulation (units wandering a 200 x 200 map, five shapes, four team colors) drawn by each renderer into a 1280 x 1280 canvas in headless Chromium, 240 frames after warm-up. Library versions: three 0.187.0, pixi.js 8.23.0, @babylonjs/core 9.38.0, bundled with esbuild. [Measured 2026-11-28, no game commit because game code was not available]

Main-thread script time per frame, in milliseconds (update unit data and submit drawing):

| Renderer | 800 units | 2,000 | 5,000 | 20,000 |
| --- | --- | --- | --- | --- |
| Canvas 2D, shapes drawn each frame | 0.77 | 1.77 | 48.6 | 192 |
| Canvas 2D, pre-drawn glow sprites | 0.91 | 1.97 | 38.6 | 212 |
| PixiJS 8 sprites | 0.37 | 0.67 | 1.60 | 5.59 |
| three.js instanced low-poly meshes | 0.38 | 0.57 | 0.77 | not completed |
| Raw WebGL2, one instanced draw | 0.08 | 0.11 | 0.26 | not completed |

Download size added, minified and gzipped: Canvas 2D 1 KB, raw WebGL2 2 KB, three.js 137 KB, PixiJS 158 KB, three.js with WebGPU renderer 222 KB, Babylon.js 350 KB.

### What I could not measure

**The test machine had no graphics card.** Chromium fell back to a software renderer (SwiftShader), so the frames per second I saw there say nothing about a real laptop, and I have left them out. That also explains the two "not completed" cells: software rendering of 20,000 lit meshes timed out. What does transfer:

- Script time for the GPU options, because that work happens on the CPU either way.
- Download sizes.
- The scaling shape: GPU options grow slowly with unit count, Canvas 2D does not.

What does not transfer: Canvas 2D's numbers (its drawing was also done in software here, and a real browser accelerates it), and any claim about GPU fill cost for glow and bloom on integrated graphics. Bloom on a high-resolution laptop screen is the most likely place for a real frame rate problem, in any of these options. [Judgment]

**To close that gap, Noah can run the benchmark on his own laptop:** [Zone Control Renderer Bench](https://claude.ai/artifact/8GRLCdLiARs2LwGGKCHQHh). Press "Measure all" and paste the results into the thread. The page is private to Noah. Its source was a throwaway prototype and is not in the repo.

## How to swap it in

A plan for the build thread. This doc changed no game code. Based on reading `src/render/` and `src/game.ts` at commit `4571dbf`.

What the code looks like today:

- The simulation (`src/sim/`) does not import anything from rendering. That part of the separation is real, and the headless balance runner is unaffected by any renderer change.
- Rendering is about 1,100 lines of Canvas 2D calls in `renderer.ts`, `drawUnits.ts`, `effects.ts`, and `shapes.ts`. The minimap (`minimap.ts`) and HUD (`ui/hud.ts`, HTML) are separate and can stay as they are.
- There is no renderer interface yet. `Game.render()` calls about ten `draw...` methods in order and hands the raw 2D context (`r.ctx`) to `drawUnits`, `drawProjectiles`, the effects system, and its own selection box code.
- Input and HUD turn screen positions into world positions through `Camera` (`sx`, `sy`, `wx`, `wy`, `bounds`), which assumes a straight top-down view. Nine call sites outside rendering use it.

Steps:

1. **Introduce one interface** that `Game` talks to, for example `render(frame)`, `resize()`, `screenToWorld(x, y)`, `worldToScreen(x, y)`, `viewBounds()`, `dispose()`. Move the body of `Game.render()` behind it and stop passing `ctx` around. The Canvas 2D renderer becomes the first implementation. This step changes no pixels and is safe to merge on its own.
2. **Route input and HUD through `screenToWorld` and `viewBounds`** instead of the camera's linear math. With a tilted camera, a click becomes a ray hitting the ground plane, and the visible area becomes a trapezoid. Unit selection keeps using simulation positions, so no per-mesh hit testing is needed. Box selection of a tilted view should test units' screen positions.
3. **Add the three.js renderer as a second implementation** behind a URL flag. Ship both until the new one draws everything.
4. **Keep the HUD, minimap, and floating text out of WebGL.** Text is where WebGL renderers are weakest and HTML is strongest, and it keeps the onboarding UI easy to change.
5. **Remove the Canvas 2D world renderer** only after Noah has compared both in real matches.

Order of work inside step 3 that shows progress early: ground and rings, then units, then structures and crystals, then fog, then effects, then bloom.

My estimate is that step 1 and 2 are small, and step 3 is the bulk: several focused sessions, not an afternoon. That is a guess from line counts, not from doing it.

## Technique notes for three.js

Brief, because [performance.md](performance.md) covers this in depth and takes precedence where the two differ. [Judgment unless tagged]

- **Units:** one `InstancedMesh` per unit type, team color through per-instance color. Write position and rotation straight into the instance matrix array each frame. Do not create one object per unit. This is what the benchmark did. [Measured]
- **Models:** build the low-poly shapes in code from a few primitives per unit. No art pipeline or model files are needed to start, and silhouettes can follow the shape table in `design/visual-style.md` (long barrel, big body, and so on).
- **Camera:** orthographic, or perspective with a narrow field of view, pitched about 60 degrees as proposed in decision V2. A wide perspective makes far units smaller than near ones, which works against pillar 1 (readable in one glance). The exact angle is an art direction call.
- **Shading:** flat-shaded, mostly unlit or one fixed light, with team color kept bright. Skip real-time shadow maps and use a soft dark blob under each unit, drawn as one more instanced layer.
- **Health bars, selection rings, projectiles, particles:** one instanced quad layer each, facing the camera. The 2,000 particle cap in the visual style guide is far below what this can handle.
- **Fog of war:** a small texture (one texel per map cell or finer) updated at simulation rate, sampled with smoothing in the ground and unit shaders. Hidden enemies are simply not submitted.
- **Bloom:** render it at half resolution and cap the device pixel ratio at 2. Provide an off switch. This is the effect to test first on Noah's laptop.
- **Import only what is used** (`import { WebGLRenderer, ... } from 'three'`) so the bundler can drop the rest.

## Reflection

- The size and script-cost numbers are solid. The frame rate question on real integrated graphics is open, and I would rather say that than quote software-renderer numbers. The benchmark page exists to close it.
- The recommendation depends on decision V1. The art direction guide recommends low-poly Night Board, which three.js fits. If Noah picks flat 2D instead, PixiJS is the better tool.
- I did not benchmark Babylon.js or a hand-written WebGPU path, only measured Babylon's size. I do not think either would change the answer, but that is judgment.
- The benchmarks used a stand-in simulation. The real game's per-frame cost (visibility checks, interpolation, effects) sits on top of these numbers. [performance.md](performance.md) describes the stress scene that should replace my benchmark once the renderer interface exists.

## Forge art set

`?art=forge` swaps the arena for the older Blender-made quarry and turns on Howitzer siege mode. It sits inside the three.js renderer: `threeView.ts` hands over to `ForgeMap` (`src/render/three/forge/map/`). See [forge-map.md](forge-map.md). Infantry and Builders are drawn, in both looks, by `ForgeUnits` (`src/render/three/forge/units/`). See [forge-units.md](forge-units.md).
