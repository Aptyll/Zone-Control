# Rendering tech: which renderer Zone Control should use

Written 2026-11-28 for Noah's question: "choose either low poly by ourselves with WebGL, or three.js, or something." Tags are explained in [../DESIGN.md](../DESIGN.md).

## Recommendation

**Move the game's world rendering to three.js (WebGL2 renderer), with units drawn as instanced low-poly meshes. Keep the HUD in HTML and keep the Canvas 2D renderer as a fallback until the new one has caught up.** [Judgment, backed by the measurements below]

Why this one:

1. **It is the only option that gives real low-poly 3D without building an engine.** Lighting, a tilted camera, depth sorting, instancing, bloom, and model loading all exist and are documented. Raw WebGL2 can do all of it, but every one of those has to be written and maintained by us.
2. **It does not lock in the art direction.** three.js can draw the current flat neon look (an orthographic camera looking straight down at flat shapes) and a low-poly look with the same code path. The art direction thread can still land either way.
3. **800 units is a small load for it.** Five instanced draw calls cover every unit. Script cost was 0.4 ms per frame at 800 units and 0.8 ms at 5,000 [Measured, see caveats]. A 60 fps frame has 16.7 ms.
4. **The cost is acceptable.** About 137 KB gzipped added to the download [Measured]. That is the price of roughly one medium image.
5. **It has a path to WebGPU later** through its second renderer, without us rewriting scene code. We do not need WebGPU now.

What would change this recommendation:

- **If the art direction thread decides the game stays strictly flat 2D**, PixiJS is the better fit: its drawing model is closest to the current Canvas 2D code, so the swap is the smallest. three.js would still work, it would just be more tool than needed.
- **If Noah's laptop numbers from the benchmark page disagree with the reasoning here**, trust the laptop. See "What I could not measure".

## Assumptions

- The game code was not on GitHub when this was written (only `main` with docs, and the design guide branch). I could not read the Canvas 2D renderer. The swap estimate relies on the build thread's statement that the simulation is separate from rendering. **This is the largest uncertainty in the effort estimate.**
- Targets are from the spec: 800 units at 60 fps on a mid-range laptop, fog of war, nuke and particle effects, fixed top-down or slightly tilted camera.
- "Mid-range laptop" is taken to mean integrated graphics from the last five or so years. Noah has not named a specific machine.
- Agents write most of the code. That lowers the cost of boilerplate but not the cost of debugging graphics bugs nobody can see in a headless test.

## The options compared

| Option | Look it can reach | 800 units at 60 fps | Added download (min + gzip) | Effort to build | Effort to swap in |
| --- | --- | --- | --- | --- | --- |
| Stay on Canvas 2D | Flat shapes. Glow only through pre-drawn sprites. No shaders, so no bloom, no heat distortion on the nuke, no lighting. | Yes, with sprites [Measured script cost 0.9 ms]. Little headroom for heavy particles. | 0 | None | None |
| PixiJS 8 | Polished 2D: sprites, additive glow, bloom and other filters, very large particle counts. No 3D. | Yes, easily [Measured 0.4 ms] | about 158 KB with the default import | Low | Low. Sprites and shapes map closely to Canvas 2D calls. |
| **three.js** | **Low-poly 3D or flat 2D. Lighting, tilt, bloom, shader effects.** | **Yes, easily [Measured 0.4 ms]** | **about 137 KB** | **Medium** | **Medium. Needs a camera, ground-plane picking, and meshes for each unit.** |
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

This is a plan for the build thread, not something this doc changed. [Judgment]

1. **Put the renderer behind one interface.** Something like `init(canvas)`, `render(state, alpha)`, `resize(w, h)`, `screenToWorld(x, y)`, `dispose()`. The simulation and input code only talk to this. The Canvas 2D renderer becomes the first implementation.
2. **Add the three.js renderer as a second implementation** behind a setting or URL flag. Ship both until the new one draws everything.
3. **Keep the HUD and minimap out of it.** HTML for panels and buttons, a small Canvas 2D for the minimap. Text is where WebGL renderers are weakest and HTML is strongest, and it keeps the onboarding UI easy to change.
4. **Picking stays simple.** With a fixed camera, a click is a ray hitting the ground plane, which gives a world position. Unit selection then uses the simulation's own positions, exactly as now. No per-mesh hit testing.
5. **The headless balance runner is unaffected**, since it does not render.

Order of work that shows progress early: ground and rings, then units, then bunkers and crystals, then fog, then effects, then bloom.

## Technique notes for three.js

Brief, because a sibling thread covers performance in depth. [Judgment unless tagged]

- **Units:** one `InstancedMesh` per unit type, team color through per-instance color. Write position and rotation straight into the instance matrix array each frame. Do not create one object per unit. This is what the benchmark did. [Measured]
- **Models:** build the low-poly shapes in code from a few primitives per unit. No art pipeline or model files are needed to start, and silhouettes can follow the shape table in `design/visual-style.md` (long barrel, big body, and so on).
- **Camera:** orthographic, or perspective with a narrow field of view, pitched roughly 55 to 65 degrees. A wide perspective makes far units smaller than near ones, which works against pillar 1 (readable in one glance). The exact angle is an art direction call.
- **Shading:** flat-shaded, mostly unlit or one fixed light, with team color kept bright. Skip real-time shadow maps and use a soft dark blob under each unit, drawn as one more instanced layer.
- **Health bars, selection rings, projectiles, particles:** one instanced quad layer each, facing the camera. The 2,000 particle cap in the visual style guide is far below what this can handle.
- **Fog of war:** a small texture (one texel per map cell or finer) updated at simulation rate, sampled with smoothing in the ground and unit shaders. Hidden enemies are simply not submitted.
- **Bloom:** render it at half resolution and cap the device pixel ratio at 2. Provide an off switch. This is the effect to test first on Noah's laptop.
- **Import only what is used** (`import { WebGLRenderer, ... } from 'three'`) so the bundler can drop the rest.

## Reflection

- The size and script-cost numbers are solid. The frame rate question on real integrated graphics is open, and I would rather say that than quote software-renderer numbers. The benchmark page exists to close it.
- I recommended three.js partly because it keeps both art directions open. If I had known the art direction was settled on flat 2D, I would have recommended PixiJS. That dependency on the sibling thread is real.
- I did not benchmark Babylon.js or a hand-written WebGPU path, only measured Babylon's size. I do not think either would change the answer, but that is judgment.
- The swap estimate was made without reading the renderer it replaces.
