# Rendering performance playbook

How Zone Control can look good and still hold 60 fps with 800+ units. This doc covers the techniques, a frame budget, and how to measure honestly. It applies to both renderer options Noah is choosing between (raw WebGL2 and three.js). It does not choose between them and it does not set the art direction; sibling docs do that.

Tags ([Spec], [Researched], [Judgment], [Measured]) are explained in [../DESIGN.md](../DESIGN.md). Sources are listed at the bottom.

## Assumptions and honesty notes

Written 2026-11-28. Read these before trusting any number below.

- **Nothing here is [Measured].** No prototype was built and no benchmark was run for this doc. Every millisecond figure is a budget (a limit we choose to hold ourselves to) or a [Judgment] estimate, not an observation. The first job of whoever builds the renderer is to replace the estimates with measurements using the method in section 15.
- **Target** [Spec + coordinator brief]: 800+ units, projectiles, particles, health bars, fog of war, and a nuke effect at 60 fps on a mid-range laptop, with the 30 Hz fixed simulation step and interpolated rendering.
- **"Mid-range laptop" is assumed to mean** [Judgment]: a 4 to 6 year old machine with an integrated GPU (Intel UHD 620 or Iris Xe class, or a base Apple M1), 8 GB RAM, a 1080p to 1600p display, running Chrome, possibly on battery. If Noah has a specific test machine in mind, that machine becomes the definition.
- **The art direction is assumed to be** either the current flat neon look or low-poly 3D seen from a top-down or tilted camera. Both are covered. Realistic lighting, skeletal animation on every unit, and large textures are assumed to be out of scope.
- **Current code** (commit `4571dbf` on `main`): Canvas 2D renderer, units stored as an array of `Unit` objects with `px`/`py` previous positions, 30 Hz simulation, device pixel ratio already capped at 2. This doc recommends nothing that requires changing the simulation's rules, only how its data reaches the screen.
- The three.js `WebGPURenderer` manual page could not be loaded during research, so the WebGPU notes rest on one maintainer forum post from October 2025 and may be out of date.

## 1. The short version

1. **The 800 units are not the hard part.** [Judgment] 800 instanced units is tens of kilobytes of data and a handful of draw calls. Any GPU from the last decade draws that easily. The budget is actually spent on three things: **pixels filled** (overdraw from glow, particles, fog, and post-processing on high-resolution screens), **JavaScript time per frame** (per-object work and garbage), and **hitches** (garbage collection, shader compilation, texture uploads).
2. **Draw everything of one kind in one draw call.** Instancing for units, projectiles, particles, health bars, and selection rings. Target 30 draw calls per frame, never more than 100.
3. **Never create one scene object per unit.** In three.js that means a few `InstancedMesh` objects, not 800 `Mesh` objects. In raw WebGL2 it means one buffer per unit type, not a loop of draw calls.
4. **Cap the pixel count.** Clamp the drawing buffer to about 2.5 megapixels, and run bloom at half resolution or lower.
5. **Allocate nothing per frame.** Typed arrays and pools, set up once.
6. **Judge by the slowest frames, not the average.** Report 95th and 99th percentile frame time in a fixed stress scene on the real target laptop.
7. **Both renderers can hit the target** [Judgment] if they follow these rules. The performance gap between a careful three.js build and a careful raw WebGL2 build at 30 draw calls is likely small compared with the gap between either of them and a careless build. This is an expectation, not a measurement.

## 2. Frame budget

At 60 fps a frame is 16.7 ms. The browser needs part of that for compositing, input, and its own bookkeeping, and we need slack for garbage collection and slower machines. So the plan budgets about half the frame. [Judgment]

### CPU (main thread), worst-case frame, 800 units in a fight

| Slice | Budget | Notes |
| --- | --- | --- |
| Simulation step | 4.0 ms per step | Runs at 30 Hz, so it lands on every second frame at 60 fps. Never more than 2 catch-up steps in one frame. |
| Fog of war grid update | 0.5 ms | Recomputed at 10 Hz, not every frame. |
| Pack and upload instance data | 1.0 ms | Units, projectiles, health bars, selection. |
| Particles and effects (CPU side) | 0.5 ms | Near zero if particles are stateless (section 7). |
| Draw call submission | 1.0 ms | About 30 calls. |
| HUD (DOM) | 0.5 ms | Update only values that changed. |
| Input, camera, audio triggers | 0.5 ms | |
| **Total** | **8.0 ms** | Leaves about 8 ms for the browser, garbage collection, and slower CPUs. |

On frames with no simulation step the total is about 4 ms. That unevenness is fine as long as the heavy frame fits.

### GPU, at about 2 megapixels on an integrated GPU

| Pass | Budget | Notes |
| --- | --- | --- |
| Ground, rings, decals, fog | 1.0 ms | One or two full-screen layers. |
| Shadows (fake) | 0.3 ms | Instanced blobs. |
| Structures and units | 1.0 ms | Small on screen, cheap shaders. |
| Projectiles, particles, effects | 1.5 ms | Overdraw is the risk. See section 7. |
| Health bars, selection, world text | 0.3 ms | |
| Bloom | 2.0 ms | Half resolution chain. Optional tier. |
| Final composite (tone map, vignette, flash) | 0.5 ms | One full-screen pass. |
| **Total** | **6.6 ms** | A nuke may add at most 2 ms for under 2 seconds. |

### Counts to hold

| Thing | Budget | Source |
| --- | --- | --- |
| Draw calls per frame | 30 target, 100 hard limit | [Judgment] |
| Units | 800 design load, test at 1,200 | [Spec] plus 50% headroom |
| Projectiles alive | 600 | [Judgment] |
| Particles alive | 2,000 | visual-style.md |
| Floating texts | 64 | visual-style.md |
| Drawing buffer | 2.5 megapixels maximum | [Judgment] |
| Blended overdraw | Average 3 full-screen layers or fewer, including post | [Judgment] |
| Per-frame heap allocation in steady play | Zero | [Judgment] |
| Texture memory | Under 64 MB | [Judgment], generous for this art style |

**Measured so far** [Measured, 2026-12-24, 4-core cloud machine without a graphics card, the 800-soldier scene of `tools/perf-scene.cjs` at 1080p]. Script times are from that machine and frame rate on a real graphics card is still unknown.

| | Before | After |
| --- | --- | --- |
| Simulation, average per tick | 4.5 ms | 2.0 ms (fog and path checks, PR 57) |
| Triangles, normal view (zoom 14) | 5.1 million | 3.5 million |
| Triangles, closest view (zoom 24) | 5.8 million | 3.9 million |
| Triangles, zoomed out (zoom 5 and 9) | 2.0 and 2.3 million | the same |
| Minimap, slowest 1% of frames | 14 to 22 ms | 1 to 3 ms |
| All script, slowest 1% of frames | 18 to 33 ms | 9 to 15 ms |
| Shader programs first compiled during a fight | 9 | 0 |
| Draw calls | 42 to 51 | the same |

**Checked again on 2026-12-25** after about 130 merges (new target rules, movement, HUD, skins) [Measured, same scene and machine type, in Chromium, versions taking turns]:

| | 2026-12-24 (PR 70) | 2026-12-25, before | after |
| --- | --- | --- | --- |
| Simulation, average per tick | 1.8 ms | 2.1 to 2.35 ms | 1.9 ms |
| Computer-only 2v2v2v2 match in Node, average per tick | not comparable | 0.8 to 0.9 ms | 0.6 ms |
| Draw calls | 42 to 51 | 36 to 43 | the same |
| Triangles, normal and closest view | 3.5 and 3.9 million | 3.5 and 4.0 million | the same |

What costs the most now is choosing targets, walking around each other (`pass` and `Crowd.way`) and fog, in about equal parts. A whole selected army costs about 2.6 ms each time the console updates (some 9 times a second), nearly all of it the browser's own layout. Measure simulation speed in the browser: Node through `tsx` makes small inner functions look far slower than they are.

**And again the same day, after the front row** (PR 211: soldiers behind those who shoot walk around to a free place) [Measured, same scene, in Chromium, versions taking turns, two or three rounds]:

| | 2026-12-24 (PR 70) | With the front row | After speeding up its search |
| --- | --- | --- | --- |
| Simulation, average per tick, 800 soldiers | 1.6 to 1.9 ms | 5.5 to 6.3 ms | 5.1 to 5.7 ms |
| The same in Node, share of ticks over 8 ms | not measured | 7 to 13% | 4 to 7% |
| Computer-only 2v2v2v2 match in Node, average per tick | not comparable | 0.8 to 0.9 ms | 0.75 to 0.85 ms |

So the heaviest fight was over the 4 ms budget, on this cloud computer. That speed-up left every fight exactly as it was:

- **What helped:** a search stops after one lap around a closed ring (a third of all steps were second laps), and who comes next in the row is remembered for the rest of the tick.
- **What did not:** remembering whole steps of the search. It saved 3% and changed fights a little, because enemies move within a tick.

**Then half as many searches, and it is just within the budget** [Measured, same scene, in Chromium, all three versions taking turns, 700 ticks each, two runs]:

| 800 soldiers | Before the front row | With it, after the first speed-up | Now |
| --- | --- | --- | --- |
| Simulation, average per tick | 2.0 and 2.2 ms | 5.5 and 5.6 ms | 4.0 and 4.0 ms |
| Ticks over 8 ms | None | 9 and 11% | 1.6 and 1.4% |
| Slowest tick | 5 ms | 30 and 43 ms | 14 and 12 ms |
| Soldiers who look for a place, per tick | | 66 | 34 |
| Computer-only 2v2v2v2 match in Node, three at once, average per tick | 1.0 ms | 1.4 ms | 1.2 ms |

- **The slowest ticks were a mistake.** A search could run in circles between a few soldiers who stand close together, for up to 900 steps. Now it stops where it has been before.
- **Fewer look, and less often.** When somebody in front falls, only the closest soldier is called, not everybody who waits within 5 units: there was room for one of them anyway. And who still has far to go looks less often. Single fights play out differently than before, but on average they last as long, as many shoot, and bunkers fall at the same time ([movement.md](../design/movement.md#the-front-row)).
- **What did not help:** keeping a place for as long as nobody takes it, and remembering the row from tick to tick. In this scene the row changes in some 13 places per tick, so whatever is remembered lasts for about two ticks.
- **No way out any more:** `FRONT.lookEvery` 8 instead of 5. It would save only another 3%, and in small fights soldiers would turn back nearly three times as often.
- **If real computers turn out too slow in big fights:** more than half of all steps still belong to searches that find nothing (`FRONT.waitEvery`, `FRONT.detour`). No single function stands out any more. The search also makes two thirds of the garbage in this scene (1.2 MB per tick, before the front row 0.4 MB).

**2026-12-26, after 110 merges to the look, the fog and the HUD** (PR 222 to 335) [Measured, same scene, in Chromium, drawing switched off]:

| | 2026-12-25 (PR 221) | 2026-12-26, before | after |
| --- | --- | --- | --- |
| Script and page layout per frame, nothing selected | 5.3 to 6.2 ms | 11.8 ms | 6.0 ms |
| The same with the whole army selected | 5.2 to 6.5 ms | 13.6 ms | 6.7 ms |
| Simulation, average per tick (Node) | 3.6 ms | 3.5 ms, the same fights | unchanged |
| Draw calls, triangles | 36 to 43, 1.8 to 3.4 million | 38 to 45, the same | unchanged |

The cause was CSS. Twelve rules began with `#hud:has(...)`. With even one of them, every number that changes anywhere in the HUD makes the browser work out the style of all of it again (2 to 6 ms), several times per frame. **Never ask with `:has()` what is inside `#hud`.** What is open is a class name on `#hud` instead, kept by `src/ui/shows.ts`, and `tests/shows.test.ts` guards it. In a profile this shows up as slow `getBoundingClientRect` or `ctx.font`, which only have to wait for it.

**First look at a real laptop** (2026-12-26: Intel Iris Xe, 8 threads, on battery, the Claude app's hidden browser pane, 1280 x 960 pixels, High) [Measured, but not a frame rate]: a frozen frame of the heavy scene took 28 to 50 ms until the graphics chip was done, and at other moments the same frame took twice as long, so the numbers only compare within one run. Leaving out one layer at a time, the soldiers and Howitzers with their shadows were nearly all of it. The floor, the fog and the effects cost little. With a tenth of the pixels it still took 28 instead of 47 ms, so triangles count at least as much as pixels. A hidden pane is only given 1 or 2 frames per second, so `?bench` says nothing there: the pane has to be in view, and the charger in.

Draw calls are over the target of 30 but well under the limit, and profiles show that submitting them is a small part of the frame, so they are not the next thing to cut. What costs script time in the slowest frames varies a lot between runs here.

If a measured slice exceeds its budget, fix that slice or renegotiate the table in a PR. Do not quietly borrow from the headroom.

## 3. Why Canvas 2D runs out, and what it is still good for

The current renderer is Canvas 2D. [Judgment] Canvas 2D can draw 800 flat shapes at 60 fps if each shape is pre-rendered once to an offscreen canvas and stamped with `drawImage`. What it cannot do cheaply is the part that makes the game look good: `shadowBlur` glow and per-call radial gradients are slow at this count, there is no instancing, no shaders for fog or bloom, and every unit costs several JavaScript calls. The current code uses `shadowBlur` and `createRadialGradient` in a few places; those are the first things that will hurt as unit counts rise.

Canvas 2D remains a good choice for the HUD icons and the minimap background, which change rarely.

## 4. Instancing and batching

**The technique.** [Researched, MDN] "Batching draw calls into fewer, larger draw calls will generally improve performance." Each draw call has a fixed CPU cost in the browser (validation, crossing into the GPU process), so 2,400 calls (800 units times body, shadow, health bar) is a problem while 30 is not. Instancing draws one mesh many times with per-instance data (position, rotation, color) read from a buffer.

**Draw call plan** (about 30):

| Layer | Calls |
| --- | --- |
| Ground with ring tint, watermark, and fog | 1 |
| Decals (scorch, order markers), crystals, rocks | 3 |
| Blob shadows | 1 |
| Structures | 2 |
| Units, one call per unit type | 6 |
| Selection rings, health bars | 2 |
| Projectiles and tracers | 2 |
| Particles (additive), shockwave rings | 2 |
| World text ("+2" pops) | 1 |
| Bloom chain and composite | 7 to 9 |
| Minimap | 1 to 2 |

**Per-instance data.** [Judgment] Keep it small and fixed-size. An example layout of 28 bytes per unit: previous position (2 floats), current position (2 floats), previous and current facing (2 floats), then 4 bytes for team, hit flash, health fraction, and flags. 800 units is 22 KB.

**Raw WebGL2.** `vertexAttribDivisor` plus `drawArraysInstanced` or `drawElementsInstanced`, one vertex array object (VAO) per unit type. [Researched, MDN] "Drawing from static, unchanging VAOs is faster than mutating the same VAO for every draw call." Set each VAO up once.

**three.js.**

- Use one `InstancedMesh` per unit type, or an `InstancedBufferGeometry` with custom attributes and a custom shader when the default 4x4 matrix per instance (64 bytes) is more than we need. [Researched, three.js forum user, not official] "If you're using a single geometry, always use InstancedMesh"; a few geometries means a few `InstancedMesh` objects. `BatchedMesh` is for many different geometries under one material and, per one forum user, its multi-draw path is slower at very high instance counts. We have about six geometries, so `InstancedMesh` fits.
- Set `instanceMatrix.setUsage(THREE.DynamicDrawUsage)`, set `mesh.count` to the live count each frame, and set `needsUpdate = true` once after writing.
- Set `frustumCulled = false` on these meshes (or keep a bounding sphere that covers the map). Otherwise three.js culls the whole batch using a stale bounding sphere and armies vanish at screen edges.
- Set `matrixAutoUpdate = false` on static objects. Keep the scene to a few dozen objects in total so three.js's per-object work (matrix updates, sorting, culling, uniform uploads) stays negligible.
- Read `renderer.info.render.calls` in the perf overlay to confirm the draw call count.

**Transparency and order.** Sorting 800 sprites every frame is avoidable. For the flat style, draw in fixed layers (ground, decals, shadows, units, effects) and accept that units within a layer overlap in buffer order. For low-poly 3D, units are opaque and the depth buffer handles order with no sorting; only effects are blended, and additive blending does not need sorting.

## 5. Textures and atlases

- [Researched, MDN] Texture atlasing lets more draws share one batch. Put all sprites, icons, particle shapes, and digits in **one atlas** (2048 x 2048 is plenty) so a texture change never splits a batch.
- **The flat neon style may need no unit textures at all.** [Judgment] Shapes can be drawn as signed distance functions in the fragment shader (a circle, a rounded box, a triangle), with the edge softened using `fwidth`. That gives crisp edges at every zoom level, a free outline, a free glow falloff, and antialiasing without multisampling.
- **Low-poly 3D may need none either.** [Judgment] Use vertex colors, with one vertex color channel as a "team color mask" so the per-instance team color tints only the parts it should. No textures means no atlas, no mipmaps, and tiny downloads.
- If textures are used: [Researched, MDN] generate mipmaps (about 33% more memory) so zoomed-out sprites do not shimmer, and allocate with `texStorage2D` in WebGL2. Leave padding between atlas cells so mipmaps do not bleed.

## 6. Fog of war in a shader

[Judgment, a common RTS approach]

1. The simulation (or a render-side helper) keeps a visibility grid. The map is 200 x 200 world units, so a 200 x 200 grid at one cell per unit is 40,000 cells. Two values per cell: "visible now" and "explored".
2. Recompute at 10 Hz, not every frame. Stamp a precomputed circle of cells around each friendly unit and structure. 800 units times a small circle is well inside 0.5 ms; measure it.
3. Upload the grid as a small two-channel texture (80 KB) with `texSubImage2D` only when it changes.
4. The ground shader samples it with linear filtering, which already gives soft edges. To avoid visible 10 Hz popping, keep the previous and current fog textures and blend between them over the update interval, or ease toward the target in a tiny offscreen pass. Either costs almost nothing at 200 x 200.
5. Apply `fogExplored` and `fogUnexplored` from the palette as a darkening and desaturation in the same ground shader. No extra full-screen pass is needed.

**Gameplay hiding stays on the CPU.** Enemy units in fog must not be submitted to the GPU at all (and must not appear on the minimap). The shader fog is only the look. Fading a unit's alpha by the fog value at its position is a nice touch at the edge but is not the rule that hides it.

Works the same in raw WebGL2 and three.js (`DataTexture` with `needsUpdate`, sampled in a custom ground material).

## 7. Particles on the GPU

At a 2,000 particle cap, the cheapest correct design is **stateless particles**. [Judgment]

- When a particle spawns, write its start position, velocity, birth time, lifetime, size, and color into the next slot of a ring buffer, and upload just that slot range.
- The vertex shader computes where it is now: `position = start + velocity * age + 0.5 * gravity * age * age`, with size and alpha as functions of `age / lifetime`. Dead particles collapse to zero size.
- Per-frame CPU cost is zero. One draw call for all particles.

Transform feedback (WebGL2) or compute shaders (WebGPU) let particles react to forces, but that is unnecessary at this count. Do not build it unless a specific effect needs it.

**The real cost of particles is overdraw.** Many large, soft, additive sprites stacked on the same pixels are the classic way to drop frames on an integrated GPU. Rules:

- Keep particles small on screen. Prefer many small sparks to a few screen-filling puffs.
- Cap the size of any single particle to a fraction of the screen (say 15% of the height).
- When the cap of 2,000 is reached, drop the lowest-salience effects first, as visual-style.md already says.
- Scale particle counts per effect by quality tier and by zoom (section 10).

**Projectiles** are a separate instanced batch with the same prev/current interpolation as units. Routine shots can be short stretched quads (tracers) rather than moving sprites.

**Persistent marks** (scorch, trails) should be instanced decals with a fade-out time computed in the shader, in a ring buffer with a cap (for example 256), so they also cost zero per-frame CPU.

## 8. Lighting and shadows on the cheap

**Flat neon style.** No lighting. Depth comes from blob shadows, outlines, and glow.

**Low-poly 3D style.** [Judgment]

- One directional light plus a sky and ground ambient term, computed in the unit shader. A custom shader (or `MeshLambertMaterial` in three.js) is enough. Avoid `MeshStandardMaterial`; physically based shading costs more per pixel and its subtlety is wasted on small top-down units.
- Flat shading from face normals gives the low-poly look for free.
- Add a rim or outline term in the shader so units separate inside a blob (design pillar 1).
- **Shadows: fake them.** A soft dark ellipse under each unit, drawn as one instanced batch, offset slightly toward the light direction. A real shadow map means drawing every unit a second time plus filtered sampling in the ground shader. On integrated GPUs that can cost 1 to 3 ms (my estimate, unmeasured) for an improvement that is hard to see from a top-down camera. If real shadows are wanted later, use one 1024 or 2048 map covering only the visible area, and put it behind the High quality tier.
- No per-unit point lights. Muzzle flashes and explosions "light" the scene through additive sprites and bloom, plus optionally an additive light-blob decal on the ground.
- **Animation without skeletons.** 800 skinned meshes is the expensive path. Use rigid parts (a turret is a second instanced batch), and shader motion: bob while walking, recoil on firing, squash on spawn, all driven by per-instance values. Vertex animation textures are the fallback if real animation clips are ever needed.

## 9. Post-processing costs

Post-processing costs scale with pixel count, not unit count, so it is where high-resolution laptop screens hurt.

| Effect | Cost | Recommendation |
| --- | --- | --- |
| Bloom | Medium | The signature effect for a neon look. Do it as a downsample then upsample chain (1/2, 1/4, 1/8, 1/16), a few texture reads per step. [Researched, ARM SIGGRAPH 2015 "dual filtering"] this style of blur was designed for weak GPUs. The whole chain touches under one full screen's worth of pixels. Budget 2 ms. |
| Tone map, vignette, color grade, screen flash | Low | Fold into the single final composite pass. |
| Antialiasing | Varies | Once we render to an offscreen target for bloom, the canvas `antialias` flag no longer helps. Options: analytic edges in the shape shaders (flat style, free), a multisampled renderbuffer resolved with `blitFramebuffer` (WebGL2, moderate cost), or FXAA in the composite pass (low cost, slightly soft). |
| Shockwave distortion (nuke) | Low | A UV offset in the composite pass, active only during a nuke. |
| Chromatic aberration, film grain | Low | Optional, composite pass, High tier only. Easy to overdo against pillar 1. |
| Depth of field, SSAO, motion blur | High | Do not use. Poor value for a top-down RTS. |
| Real-time shadows | High | See section 8. |

Notes:

- **Bloom without post-processing** is possible: bake the glow into each sprite or shape as a soft additive halo. It costs overdraw instead of a pass. It is the right fallback for the Low tier.
- **HDR targets.** Bloom looks best when bright things can exceed 1.0, which needs a half-float render target (`RGBA16F`, requires the `EXT_color_buffer_float` or `EXT_color_buffer_half_float` extension in WebGL2). Check `getExtension` and fall back to 8-bit with a brightness threshold. I believe support is near universal on desktop but have not verified current numbers.
- [Researched, MDN] Call `invalidateFramebuffer` on targets whose contents are not needed again. This mostly helps tile-based GPUs (Apple, mobile).
- **three.js.** The stock `EffectComposer` with `UnrealBloomPass` works but each pass is a separate full-screen draw, and extra passes add up. The `postprocessing` library (pmndrs) merges compatible effects into one pass and is usually the cheaper route. I have not benchmarked either for this project.
- **Nuke.** Build it from cheap parts: one shockwave ring quad, a full-screen flash as a single uniform in the composite pass, 300 to 500 particles, a scorch decal, and screen shake (a camera offset, free). Avoid stacking several screen-sized additive layers; that is what blows the 2 ms nuke allowance.

## 10. Level of detail by zoom

In a top-down RTS, zoom decides how many units are on screen and how many pixels each one gets. Zoomed all the way out, 800 units are each a few pixels wide and detail is wasted. Zoomed in, there are few units and each can afford more. [Judgment]

| On-screen unit size | What to draw |
| --- | --- |
| Under about 6 px | A simple team-colored shape per unit (role still readable by silhouette). No barrels, no shadows. Health bars only for structures. Particle counts at 25%. |
| 6 to 20 px | Full shape or the low-detail mesh. Blob shadows. Health bars on damaged units. Particle counts at 50 to 100%. |
| Over 20 px | Full mesh or shape with details, rim light, turret parts, full effects. |

Implementation is a per-frame choice of which geometry and which uniforms each batch uses, based on camera zoom. It is not a per-unit decision, so it costs nothing on the CPU. Fade between levels over a short zoom range to avoid a visible pop.

**Culling.** For a top-down camera the visible area is a world-space rectangle. Skip units outside it while packing the instance buffer. At 800 units even this is optional for the GPU, but it matters for effects: do not spawn particles, texts, or sounds for off-screen events.

**Shadows.** Detailed models cast their shadow from their coarsest level, as separate meshes on `SHADOW_LAYER` that only the sun's shadow camera sees.

**Minimap.** The unit layer is redrawn 15 times a second and reused in between (`src/render/minimap.ts`). The original plan: draw units as one batch of points into a small texture, and refresh it at 5 to 10 Hz rather than every frame.

## 11. Getting data from the simulation to the GPU

### Layout

The simulation currently stores units as objects (`Unit` in `src/sim/entities.ts`). Reading 800 objects per frame is acceptable. The renderer should still own **preallocated typed arrays** (`Float32Array`, `Uint8Array`) sized for the maximum count, and pack into them without creating any objects. If profiling later shows the simulation itself is the bottleneck, moving unit fields into typed arrays ("structure of arrays") helps both the simulation and the packing step, but that is a simulation refactor and out of scope here.

### Interpolation: let the vertex shader do it

Rendering at 60 fps (or 144) from a 30 Hz simulation means drawing each unit between its previous and current tick positions. Two options:

- **A. Interpolate on the CPU every frame** and upload final positions. Simple. Costs a pack and upload every frame.
- **B. Upload previous and current state once per simulation tick, and pass the interpolation factor as a single uniform.** [Judgment, recommended] The vertex shader does `mix(prev, curr, alpha)`. Uploads drop to 30 per second regardless of display refresh rate, and frames between ticks cost almost no CPU. This is what makes 120 and 144 Hz displays cheap.

Details that are easy to get wrong with option B:

- A unit that spawned this tick needs `prev = curr`, or it will streak in from wherever its buffer slot's last occupant stood.
- Facing angles must interpolate along the shortest arc.
- Anything that should react faster than a tick (hit flash, selection) can use a time uniform and a per-instance start time.

### Uploads

- One preallocated buffer per batch, created with `DYNAMIC_DRAW`, updated with a single `bufferSubData` call covering the live range. WebGL2's `bufferSubData(target, offset, data, srcOffset, length)` form avoids creating a temporary subarray view.
- Do not upload per unit. Do not recreate buffers.
- [Researched, MDN] Never call `getError`, `getParameter`, `checkFramebufferStatus`, or `readPixels` during a frame; they force the browser to wait for the GPU. Keep them for startup and debug builds.
- Camera and other shared values go in a few uniforms (or one uniform buffer in WebGL2). This is small either way at 30 draw calls.
- three.js: write into the attribute's `array`, then set `needsUpdate = true`; limit the uploaded range with the attribute's update range API (its name has changed between releases, so check the docs for the version in use).

### Simulation timing

- Cap catch-up at 2 steps per frame so one slow frame cannot snowball. The current loop already clamps the frame delta, which is the same idea.
- Spread expensive periodic work (target scans, flow field builds, fog) across ticks so no single tick is much heavier than the rest. A heavy tick shows up as a stutter every N frames even when the average looks fine.
- **Later option, not needed now:** run the simulation in a Web Worker so it has its own CPU core. Sharing memory with the worker needs cross-origin isolation headers, which some static hosts (GitHub Pages, as far as I know) cannot set directly. Only worth the complexity if the 4 ms step budget cannot be met.

## 12. Garbage collection pressure

Garbage collection pauses are the most common cause of "it says 60 fps but feels choppy". The goal is zero allocations per frame during steady play. [Judgment]

- Pools for particles, projectiles, floating texts, and effects. Ring buffers where order does not matter.
- No `map`, `filter`, `forEach`, spread, or closures in per-frame or per-tick loops. The current `effects.ts` rebuilds four arrays with `filter` each update and builds a `Map` per draw; these are small today and are the pattern to move away from.
- No temporary `{x, y}` objects or arrays for math. Use numbers, or write into a reused scratch object.
- No per-frame string building (`"rgba(" + ...`), including for canvas styles. Precompute.
- HUD: write to the DOM only when a value changes. Never rebuild `innerHTML` on a timer during a fight.
- **No endless CSS animation during a match, not even out of sight.** `visibility: hidden` does not stop one. The 64 squares of the loading picture went on behind every match and cost 0.7 ms of style work a frame, as much as all the rest of the page (measured on 2026-12-26 in Chromium without a graphics card: 1.3 ms with them, 0.6 ms without). `controls-e2e speed` looks for such loops now.
- three.js: reuse scratch `Vector3`, `Matrix4`, and `Color` objects; avoid `.clone()` in loops.
- Load-time allocation is fine. Do it all before the match starts.

How to check: record 20 seconds in the Chrome DevTools Performance panel with the memory track on. A flat or very slowly rising heap line is the goal; a fast sawtooth means per-frame garbage. The "Allocation sampling" profile in the Memory panel points at the functions responsible.

## 13. Avoiding hitches

- **Compile every shader at load time**, behind the loading screen, and draw each one once to a tiny offscreen target so the driver finishes its work. Otherwise the first nuke freezes the game for a moment while its shader compiles. The `KHR_parallel_shader_compile` extension lets compilation finish without blocking where it is supported (three.js exposes this as `renderer.compileAsync`).
- **How the game does it:** `ThreeView.warm` is a promise that settles once every shader is compiled and every layer has been drawn once into a single pixel of the real canvas. An offscreen target is not enough, because three.js compiles a different program for it. A new layer with its own shader is covered if it is in the scene from the start; check with `renderer.info.programs.length` before and during a fight.
- **Upload every texture at load time.**
- **Resize carefully.** [Researched, MDN] Changing the canvas size clears it and reallocates. Resize at most once per frame, at the start of the frame, and reallocate post-processing targets only when the size truly changed.
- **Handle context loss.** [Researched, MDN] The GPU can drop the context when memory is short. Listen for `webglcontextlost` and `webglcontextrestored` and rebuild GPU resources. three.js handles most of this for built-in objects.

## 14. Resolution and context settings

- **Clamp the drawing buffer.** A laptop with a 2880 x 1800 screen at device pixel ratio 2 has 5.2 million pixels, 2.5 times a 1080p screen. Integrated GPUs feel that directly. The ratio is capped at 2, and Medium and Low also cap total pixels. High does not, because Noah has not seen what a cap does to the default look on a large screen. [Researched, MDN] "Consider reducing canvas.width and height and keeping canvas.style.width and height at a constant size."
- **Quality levels (built 2026-12-24).** The table is `QUALITY` in `src/render/three/style.ts`; `src/render/quality.ts` picks the level and `ThreeView.applyQuality` applies it, also in the middle of a fight. High is the full look. Lower levels draw fewer pixels, smaller or no shadow maps, coarser models and no small smoke from single shots, and the soldiers in the unit display stand still. Units, health bars, team colors and explosions stay at every level. `?quality=high|medium|low` sets it for one visit.
- **Automatic (the default)** starts at High and steps down when two stretches of 2 seconds in a row average over 19 ms per frame (`src/perf/governor.ts`). If two steps did not fix it, it goes back up for a moment to compare, and stays at the better picture when lower was no faster (a slow processor, or a 30 or 50 Hz screen). It never steps up during a match otherwise. The level is remembered; after a week it tries one step better. Nobody is told during a match; the settings say where it stands. The thresholds are [Judgment], tested on simulated computers only.

[Measured, 2026-12-24, same scene and machine as section 2]

| | High | Medium | Low |
| --- | --- | --- | --- |
| Triangles, normal view (zoom 14) | 3.5 million | 2.0 million | 1.0 million |
| Triangles, closest view (zoom 24) | 4.0 million | 2.2 million | 1.1 million |
| Draw calls, normal view | 50 | 50 | 33 |
| Pixels drawn, at most | the whole screen, up to pixel ratio 2 | 2 million | 1 million |
| Shadow map | 2048 | 1024 | none |

How much faster the lower levels are on a real graphics card is not known yet.
- **Context attributes.** `antialias: false` when rendering through an offscreen target. `powerPreference: 'high-performance'` so dual-GPU laptops prefer the stronger GPU (it is a hint, not a guarantee). `preserveDrawingBuffer: false`. [Researched, MDN] "Avoid alpha:false, which can be expensive"; MDN suggests leaving alpha on and writing 1.0 instead. That advice surprised me and may depend on platform, so measure both.

## 15. Measuring performance honestly

Easy ways to fool ourselves, and what to do instead.

1. **An fps counter capped at 60 hides everything.** It reads 60 whether a frame took 3 ms or 16 ms. Measure **milliseconds of work per frame**, split into simulation, render CPU, and (where possible) GPU.
2. **Averages hide stutter.** Report the median, 95th percentile, 99th percentile, and worst frame time, plus the count of frames over 16.7 ms and over 33 ms. A game with a 7 ms average and a 60 ms hitch every two seconds feels bad.
3. **Timing draw calls on the CPU does not measure the GPU.** WebGL calls return immediately and the GPU does the work later. For GPU time: the `EXT_disjoint_timer_query_webgl2` extension gives real numbers where it exists, but [Researched, MDN] it has "limited availability" and is not in all major browsers, so treat it as a development tool on Chrome. A portable check is the resolution test: halve the drawing buffer; if frame time drops sharply, we are limited by pixel fill.
4. **`performance.now()` is deliberately coarse.** [Researched, MDN] 100 microseconds in normal pages and 5 microseconds in cross-origin isolated pages, and browsers may coarsen further. That is fine for timing a whole simulation step, and useless for timing one small function. Accumulate over many frames.
5. **Vsync hides headroom.** To see how much room is left, launch Chrome with `--disable-frame-rate-limit` for benchmarking, or rely on the millisecond measurements above. I have not rechecked that this flag still behaves the same in current Chrome.
6. **Use a fixed stress scene.** Seeded and repeatable: 800 units (and a 1,200 unit variant) from all four players fighting at the center, particle cap reached, one nuke at a fixed time. Run it at three zoom levels. Run 60 seconds and discard the first 5 (code warm-up and shader compiles). Without a fixed scene, before-and-after comparisons mean nothing.
7. **Measure on the target laptop,** at its native resolution, on battery as well as plugged in, in a production build, with DevTools closed and extensions off (a guest profile works). Check `chrome://gpu` first to confirm hardware acceleration is on. A developer desktop with a discrete GPU proves nothing about the target.
8. **CPU throttling is only half a proxy.** DevTools "4x slowdown" imitates a slow CPU. Nothing in DevTools imitates a slow GPU. For that, raise the resolution or use a real machine.
9. **Headless browsers measure the wrong GPU.** Playwright's headless Chromium usually renders with a software rasterizer. It is good for catching regressions in CPU-side numbers (simulation ms, draw call count, instance counts, allocations) in CI. It says nothing about real GPU time, so do not quote its frame rate.
10. **High refresh screens change the budget.** On a 120 or 144 Hz laptop `requestAnimationFrame` fires that often and the frame budget shrinks to 8.3 or 6.9 ms. Rendering must be time-based (it is), and option B in section 11 keeps the extra frames cheap. Decide whether the target is "60 fps everywhere" or "native refresh where possible"; I assumed the first.

### What exists (2026-12-24)

- **F3** (or `?fps` in the address) opens the frame rate display: the last seconds as a graph, a plain word for how it feels, and **Copy results**, which copies the whole match's numbers with the browser and graphics card. Code: `src/ui/perfPanel.ts`, `src/perf/frameLog.ts`.
- **`?bench`** runs the fixed heavy scene (`src/perf/stress.ts`: 800 soldiers, burning bunkers, a nuke every 10 seconds of simulation) at four zoom levels and shows a table to copy. This is what to ask a friend to run.
- **`node tools/perf-scene.cjs <url> [quality]`** draws exactly the same frames every run (its `SHOTS` stills can be compared pixel by pixel) and reports draw calls, triangles and script time for the same scene without a graphics card. It says nothing about frame rate.

### Perf overlay (the original plan)

Build a toggleable overlay (for example F3) early, showing: simulation ms per step, render CPU ms, GPU ms when the timer extension is present, draw calls, counts of units, projectiles, and particles, drawing buffer size, the current quality tier, and a scrolling frame-time graph with the 16.7 ms line. The game loop already records simulation and frame time, which is a good starting point. The same numbers should be readable from the console so a script can collect them from the stress scene.

### Reporting format for PRs

For any change that could affect performance, paste a before and after table: machine, browser version, resolution, scene, then median, p95, p99, worst frame time, simulation ms, draw calls. Tag results [Measured] with date and commit, as DESIGN.md asks.

## 16. Raw WebGL2 and three.js side by side

Performance-relevant differences only. The choice itself belongs to the sibling thread.

| Topic | Raw WebGL2 | three.js |
| --- | --- | --- |
| Instancing | `drawArraysInstanced` with our own compact layout. | `InstancedMesh` (64-byte matrix per instance) or `InstancedBufferGeometry` with a custom shader for a compact layout. |
| CPU overhead per frame | Only what we write. | Small fixed cost per scene object. Negligible if the scene has a few dozen objects, a problem if it has one per unit. |
| Shader interpolation (section 11, option B) | Natural. | Needs a custom shader or shader patch, since `InstancedMesh` expects one matrix. |
| Fog texture, particles, health bars | Hand-written, about the same effort for each. | Custom `ShaderMaterial` for each. The built-in materials do not cover these. |
| Post-processing | Hand-written framebuffer chain. Full control over pass count. | `EffectComposer` or the pmndrs `postprocessing` library. Faster to set up, easier to accidentally add passes. |
| Low-poly 3D extras | We write the camera math, model loading, and lighting. | Built in (glTF loader, cameras, lights, shadow maps). |
| Ways to go wrong | Forgetting state, leaking resources, more code to maintain. | One `Mesh` per unit, heavy materials, stray `.clone()` calls, stale bounding spheres. |
| Download size | A few KB of our own code. | A few hundred KB before compression (from memory, check the bundle). Irrelevant to frame rate. |
| WebGPU path | A separate rewrite. | `WebGPURenderer` exists with a WebGL2 fallback, but [Researched, three.js maintainer, October 2025] it "is currently experimental, including the WebGL fallback" and is "an entirely separate renderer". Do not plan the budget around it until it is checked again. |

[Judgment] Since most of the hot path (units, particles, fog, health bars) ends up as custom shaders in either case, three.js saves the most time if the game goes low-poly 3D (models, cameras, lights) and the least if it stays flat 2D. In neither case is three.js likely to be the reason a frame is slow, provided the rules in section 4 are followed.

## 17. Order of work

When the renderer is built, this order keeps performance provable at every step. [Judgment]

1. Perf overlay and the fixed stress scene, against the current Canvas 2D renderer. This gives the baseline numbers.
2. Instanced units with shader interpolation. Confirm 1,200 units cost under 1 ms of CPU.
3. Ground and fog shader.
4. Projectiles, health bars, selection, stateless particles, decals.
5. Bloom and composite, with quality tiers and the pixel cap.
6. Nuke effect, measured against its 2 ms allowance.
7. Dynamic resolution and zoom level of detail.
8. Fill in a [Measured] table in this doc and correct every estimate that turned out wrong.

## Open questions

- **What is the target laptop?** The whole budget depends on it. An answer from Noah (or a machine to test on) replaces the assumption at the top.
- **60 fps or native refresh rate?** Assumed 60.
- **How wrong are the GPU estimates?** Unknown until step 1 and step 5 above produce numbers. The bloom and particle overdraw figures are the least certain.

## Sources

- MDN, "WebGL best practices": https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices (batching, atlases, VAOs, blocking calls, canvas size, `alpha:false`, `invalidateFramebuffer`, mipmaps, context loss). The page was read in part directly and in part through a summary.
- MDN, "High precision timing": https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/High_precision_timing (timer resolution).
- Chrome for Developers, "Aligning timers with cross origin isolation restrictions" (2021): https://developer.chrome.com/blog/cross-origin-isolated-hr-timers
- MDN, "EXT_disjoint_timer_query": https://developer.mozilla.org/en-US/docs/Web/API/EXT_disjoint_timer_query (limited availability; the WebGL2 variant is `EXT_disjoint_timer_query_webgl2`). The browser support table was not readable during research.
- three.js docs, `BatchedMesh`: https://threejs.org/docs/pages/BatchedMesh.html
- three.js forum, "How to choose between InstancedMesh and BatchedMesh?" (2025, user opinions): https://discourse.threejs.org/t/how-to-choose-between-instancedmesh-and-batchedmesh/81221
- three.js forum, "WebGPURenderer forceWebGL true vs WebGLRenderer" (maintainer reply, October 2025): https://discourse.threejs.org/t/webgpurenderer-forcewebgl-true-vs-webglrenderer/87805/2
- ARM, "Bandwidth-efficient rendering" (Marius Bjørge, SIGGRAPH 2015), the dual filtering blur. Cited from memory of the talk; the slides were found but not re-read: https://community.arm.com/cfs-file/__key/communityserver-blogs-components-weblogfiles/00-00-00-20-66/siggraph2015_2D00_mmg_2D00_marius_2D00_slides.pdf

Everything not tagged [Researched] is the author's judgment from general graphics programming practice and has not been verified against this game.

## Reflection

What this doc is confident about: the shape of the solution (instancing, few draw calls, capped pixels, no per-frame garbage, shader interpolation) is standard and low risk. What it is not confident about: every millisecond figure for the GPU. Integrated GPUs vary widely, and the neon look leans on bloom and additive particles, which are exactly the fill-heavy effects those GPUs handle worst. The budget table should be treated as a hypothesis, and the stress scene and overlay should exist before any visual upgrade, so the first real numbers arrive early.
