# Art direction guide: "Night Board"

**The board and bunker sections are superseded.** Noah picked "Light Lines" on 2026-12-24; see [arena.md](arena.md). The rest (hierarchy, effects, UI) still applies where it does not conflict.

This is the art direction guide for Zone Control. It recommends one art direction, gives the palettes, and specifies each element closely enough that an agent can build it without guessing. It extends [../design/visual-style.md](../design/visual-style.md), which stays the source for the principles (hierarchy, value contrast, silhouette, restrained juice). Tags such as **[Spec]**, **[Researched]**, **[Judgment]** and **[Measured]** are explained in [../DESIGN.md](../DESIGN.md).

Written 2026-11-28 by the art direction research thread. No game code was changed.

![Night Board palette and shape sheet](night-board-sheet.png)

The sheet above is a flat 2D sketch of the colors, silhouettes and layering. It is not a render of the game, and it has not been tested in motion.

A rendered 3D concept of this direction, with stills, an MP4 and a GIF, is in [concepts/night-board/](concepts/night-board/README.md) (code in `concepts/night-board/` at the repo root).

## 1. Assumptions

- The game on `main` renders with Canvas 2D at 5 to 32 pixels per world unit, 14 by default (`src/render/camera.ts`). A Trooper is 1 world unit wide, so it is about 14 pixels on screen by default and 5 pixels at full zoom out. Every choice below is made for that size.
- Unit names follow the code on `main`: Trooper, Raider, Brute, Sniper, Howitzer.
- Sibling threads decide the renderer (raw WebGL, three.js, or other) and the performance plan. This doc says what the look needs from them (section 10) and gives a version that works on today's Canvas 2D renderer if the answer is "stay 2D for now".
- Nobody on the project has a 3D modelling pipeline. "Low poly by ourselves" is read as: shapes defined in code, with no imported model files.
- I could not open or play the reference games in this session. The reference lessons come from developer interviews and articles (section 12) plus my own knowledge of the games, and are tagged accordingly.

## 2. The recommendation in short

**Build "Night Board": chunky low-poly game pieces, lit like miniatures, on a dark board that glows only where something matters.** **[Judgment]**

- Units are simple faceted solids (an 8-sided puck, a wedge, a block, a tall diamond, a hexagonal tank) whose top faces are pure team color. They cast soft shadows. They read as toy soldiers on a board, not as icons on a radar.
- The ground stays dark and quiet, as the current guide already says, but is lifted from near black to a dusk blue-grey so shadows and depth can show.
- Glow is reserved. Only crystals, projectiles, explosions, ring borders and warnings glow. Unit bodies never bloom, so a blob of 200 units stays a set of crisp shapes.
- It is a low-poly direction, which is what Noah asked about, but it keeps the readability rules and most of the palette logic of the neon guide. It is an upgrade of the current look, not a restart.

It can ship in two steps, so the look does not have to wait for the renderer decision:

1. **Step A, "2.5D" on the current Canvas renderer.** Draw each unit as a top face, darker side faces offset a few pixels down, and a blob shadow. This is what the sheet above shows. My guess is that this gets most of the visual gain for a small cost, but that is untested.
2. **Step B, real 3D.** If the renderer thread picks WebGL or three.js, the same shapes become instanced meshes under one light with a fixed tilted camera, plus bloom on effects.

## 3. The three directions compared

| | A. Neon flat vector (current) | B. Daylight low-poly (Bad North, Thronefall style) | C. Night Board (recommended) |
| --- | --- | --- | --- |
| What it is | Flat glowing shapes on blue-black | Soft pastel 3D terrain, cute units, bright sky light | Low-poly solid pieces with team color tops on a dark dusk board, glow only on effects |
| Readability at 14 px units | Very good. Bright shape on dark ground. | Risky. Light ground cuts contrast for yellow and light blue teams, and unit detail vanishes at this size. | Very good. Same bright-on-dark contrast as A, plus shadows that separate units in a blob. |
| Looks good in a still | Good but generic. Reads as "prototype" or "radar screen" unless the bloom is excellent. | Excellent when terrain is the star. Zone Control's map is a flat open board, so there is little terrain to show off. | Good to very good, in my judgment. Depth, shadows and facets make a still look like a finished game. Not yet proven with a real screenshot. |
| Effects (nukes, tracers, kills) | Strong. Glow on dark is the best case for effects. | Weaker. Additive glow washes out on light ground. | Strong, same as A. |
| Cost to build | Lowest. Already built. | Highest. Needs terrain art, water or sky, gentle lighting, and more unit detail to carry the cute look. | Middle. Shapes in code, one light, blob shadows. Step A needs no new renderer. |
| Fits "understand it in a minute" | Yes | Yes | Yes, and solid pieces make "these are my soldiers" a little more obvious than abstract icons |
| Main risk | Looks cheap in screenshots | Readability, and a large art load | Middle ground could feel like neither style if done timidly |

Why not pure B, since Noah raised low poly: the games that made daylight low-poly famous put a small number of units on beautiful terrain, viewed fairly close. Bad North's developers describe the look as "a very soft art style with these cute characters" and kept its play space to one small island. Zone Control is the opposite case: up to 800 units, each about 14 pixels, on a flat open board. At that size the lighting and the palette do the work, and model detail is invisible. So the recommendation takes the parts of low poly that survive at this scale (solid faceted forms, one strong light, shadows, a small flat-color palette) and leaves out the parts that do not (detailed terrain, pastel ground, cute character detail).

## 4. What the references teach

Each line is tagged with how well it is sourced.

- **Bad North** [Researched, developer interview]. "We didn't want there to be a need to read anything." No stat numbers, minimal popups. Lesson: show state in the world (a damaged bunker looks damaged) before adding HUD text.
- **Planetary Annihilation** [Researched, developer interview]. The look was kept "light, clean, and colorful" because the game is mostly seen from far away, and the team tuned the art separately for "close zoom, medium zoom, and far zoom". Units are plain up close on purpose. Lesson: design zoom tiers (section 9), and spend nothing on detail that the normal camera cannot show.
- **StarCraft II** [Researched, 2007 art panel report]. "Nothing is subtle", strong silhouettes and exaggerated proportions, models checked "from the traditional RTS overhead view", and effects kept "tight, fast, and quick" with extra fanfare only for major events. Lesson: exaggerate the one feature that names each unit, and keep routine effects short.
- **Team Fortress 2** [Researched, Valve talk report]. Classes were separated by silhouette and teams "through the colors alone"; saturation was kept for the things that matter; a darker fog made silhouettes hard to read until it was lightened. Lesson: shape answers "what is it", color answers "whose is it", and the ground must not be so dark that shapes and shadows merge into it.
- **Unit clarity in RTS** [Researched, Wayward Strategy]. "Making players waste time to know what unit composition they are fighting is bad design." Size differences between unit classes carry a lot of the read.
- **.io games** [Researched, talk by a developer of several .io games, plus a UX article with unsourced figures]. Players must "get the hang of game mechanics within 60 seconds", the games load "within five seconds on low end hardware" with a core download under 5 MB, and screens are mostly empty space. He also says .io games "don't need fancy graphics to do well". Lesson: load time and an uncluttered screen are part of the visual first impression. This also argues for shapes made in code instead of downloaded models and textures.
- **Low-poly craft** [Researched, three practitioner articles]. Use flat colors and "create the complexity with lighting"; warm highlights and cool shadows; commit to hard facets and never smooth low geometry; keep polygon density consistent; one small shared palette so "recoloring the entire game becomes editing one image"; and a thumbnail test: "strong silhouettes, high contrast, and one clear focal point survive shrinking".
- **Mindustry, Thronefall, Mechabellum, Beyond All Reason, territorial.io** [Judgment, from my own knowledge; I found no usable sources in this session]. Mindustry and territorial.io show that territory painted in team color makes "who is winning" readable from a thumbnail. Thronefall shows how far flat color, an outline, and one warm light can go. Mechabellum and Beyond All Reason show very large fights staying readable through big unit-size differences and distinct projectile types per unit.

## 5. The look in one page

Five rules. When a later choice is unclear, apply these in order.

1. **Dark board, bright pieces.** The ground never exceeds about 15% lightness. Unit top faces are the brightest large shapes on screen.
2. **Team color is the whole top of a unit.** At 14 pixels there is no room for trim. No grey metal bodies with a colored stripe.
3. **Shape, height and one black marking say the unit type.** Never color.
4. **Light from the top left, shadows to the bottom right.** One warm key light, one cool fill. Every unit, structure and rock obeys it, including in the 2.5D version.
5. **Glow means "pay attention".** Only effects, crystals, ring borders and warnings glow. If a thing glows, it is either dangerous, valuable, or happening right now.

### Camera

- **Step A (Canvas 2D):** straight top-down, as now. Fake height by drawing side faces offset downward.
- **Step B (3D):** a fixed tilt, about 60 degrees above the horizon, with a narrow field of view (about 30 degrees) so the map does not look distorted and the rings stay close to circular. No free rotation. **[Judgment]** A straight-down 3D camera would hide every side face and waste the 3D, so real 3D only pays off with a tilt. The spec says "top-down"; I read a fixed tilt as still top-down in the way StarCraft is, but it changes how box selection and range circles map to the screen, so it is listed as open decision V2.

### Lighting

**[Judgment, with technique from Researched low-poly sources]**

| Light | Value | Notes |
| --- | --- | --- |
| Key | Warm white `#FFE9C8`, from the top left of the screen, about 50 degrees above the ground | Gives each faceted piece a light side and a dark side |
| Fill | Cool blue `#6F8FBF` at about 35% of key strength, from above | Keeps shadowed faces colored instead of black |
| Team color floor | Top faces never render darker than 85% of the flat team color | Lighting must never make ownership ambiguous |
| Side faces | Same hue at about 42% value | In Step A this is a flat color. In Step B the light produces it, clamped to 35% to 60%. |
| Shadows | Soft dark blob under each piece, offset down and right by about 0.9 of the piece's height, `#000000` at 45% | Blob shadows, not shadow maps. They are cheap and read better at this size. |
| Bloom | On effects, crystals, ring borders only | Threshold set so unit bodies and the HUD never bloom |

## 6. Palettes

All of these belong in the palette config (`src/render/palette.ts` and the color entries in `src/config.ts`) so the game can be re-themed in one place.

### Ground

The build currently uses ring colors between `#0a111d` and `#1c1420`. Night Board lifts them slightly so shadows are visible, and keeps the existing idea that the ground gets warmer and lighter toward the center.

| Token | Hex | Use |
| --- | --- | --- |
| `void` | `#0B0F15` | Outside the map |
| `ring1` | `#18202A` | Outer ring, slate |
| `ring2` | `#172830` | Second ring, teal |
| `ring3` | `#20233A` | Third ring, indigo |
| `ring4` | `#2D2438` | Center, plum, the lightest and warmest |
| `ringLine1..4` | `#3A6EA8`, `#2FD3C4`, `#9A7BFF`, `#FFB347` | Ring border lines, kept from the build. Thin, slight glow. |
| `facet` | plus or minus 3% lightness per ground facet | Large irregular triangles, 6 to 10 world units across, give the low-poly feel with no relief |
| `scorch` | `#0A0D12` | Death and nuke marks |

### Team colors

Keep the colorblind-safe set from the style guide. **[Researched + Judgment]**

| Player | Top face | Side face (42%) | Light edge (145%) |
| --- | --- | --- | --- |
| You (always) | `#4DB3FF` | `#204B6B` | `#9DD4FF` |
| Orange | `#FF9F1C` | `#6B420B` | `#FFCA80` |
| Pink | `#E67FC0` | `#603550` | `#F1B8DC` |
| Yellow | `#F2E24C` | `#655E1F` | `#F8EF9C` |

Contrast of each team color against each ring color, computed with the WCAG formula **[Measured, 2026-11-28, calculation only, not a playtest]**: blue 6.5 to 7.2, orange 7.2 to 8.0, pink 5.7 to 6.4, yellow 11.1 to 12.3. All are above 4.5. Pink is the weakest and yellow the strongest, so if a team looks faint in play it will be pink.

A mismatch to fix: the build's `PLAYER_COLORS` are blue `#38b6ff`, red `#ff4a5a`, yellow `#ffc53d`, green `#4cff9a`. That set includes a red and green pair, which the style guide rules out. It also puts an enemy in red, which this guide reserves for danger. I have not run a color vision simulation on either set, so treat "the guide's set is safer" as expected, not verified.

### Accent colors

| Token | Hex | Reserved for |
| --- | --- | --- |
| `danger` | `#FF3B3B` | Nuke warning, "under attack", unaffordable. Nothing else is red. |
| `mineral` | `#FFD54A` | Mineral counter, "+N" pops, costs. Nothing else is gold. |
| `hitFlash` | `#FFFFFF` | Hit flash, selection rings |
| `nukeCore` | `#FFF3C4` | Center of the blast |
| `nukeFire` | `#FF7A2E` | Fireball and embers |
| `slow` | `#9BE8FF` | Brute slow effect |
| `shield` | `#7CF5D0` | Shield tower aura |
| Crystals | `#58C7FF`, `#FF5A6E`, `#B57BFF` | Blue 50, red 100, purple 250 |

The red crystal and the orange `nukeFire` are the two places where an accent sits near a reserved or team color. The crystal is distinguished by its gem shape and glow. If playtests show confusion with `danger`, shift the red crystal toward magenta.

## 7. Per-element specs

Sizes are in world units. "Tris" is a triangle budget for Step B. Shapes are generated in code.

### Units

| Unit | Top silhouette | Solid form | Height | Black marking | Tris | Role cue |
| --- | --- | --- | --- | --- | --- | --- |
| Trooper | 8-sided disc, 1.0 wide | Short faceted puck with a slightly domed top | 0.5 | Short stub barrel, forward | 40 | Small and many |
| Raider | Arrowhead with a notched tail, 1.0 wide, 1.3 long | Low wedge, nose down, tail high | 0.35 | None. The notch is the mark. | 30 | Fast, aggressive, always points where it moves |
| Brute | Square with cut corners, 1.5 wide | Heavy block, widest and bulkiest infantry | 0.8 | Square inset on the top | 60 | Tough |
| Sniper | Tall narrow diamond, 0.8 wide, 1.4 long | Tallest piece, a slim spike | 1.0 | Long thin barrel, 1.5 long, extends past the body | 50 | Long range |
| Howitzer | Hexagon, 2.2 wide | Wide low hull, separate hexagonal turret that turns to its target | 0.8 hull, 1.2 with turret | Thick barrel, 1.8 long | 150 | Artillery |
| Builder | Pentagon, 1.2 wide | Small piece that hovers 0.3 above the ground with a soft ring under it | 0.4 | White ring on top, slow pulse | 60 | Not a fighter, precious |

Rules for all units:

- A thin edge highlight in the light team color on the top face, 1 pixel, so pieces separate inside a blob. In Step B this is a bevel that catches the key light.
- Units face their target when shooting, and their move direction otherwise. Turn speed is fast but not instant (about 0.1 s), so blobs look alive.
- Idle motion: none for infantry. The builder bobs. Too much idle motion in an 800-unit scene is noise.
- Selected: a white ring on the ground under the piece, not a tint on the piece. Team color is never altered by selection.
- Damaged: health bar as in the style guide. No texture damage.

### Bunkers and structures

| Element | Form | Detail |
| --- | --- | --- |
| Bunker | Octagonal low fort, 5.0 wide, 1.6 high, sloped walls | Roof is team color with a darker inset. A large white emblem on the roof shows the unit shape it spawns. Under 50% health: the roof cracks (two dark lines) and it emits thin smoke. Under 25%: small fires. A paused bunker (supply cap) dims its emblem. |
| Supply depot | Low square pad with three stacked crates, 2.5 wide | Team color lids |
| Sensor tower | Thin mast, 2.5 high, with a slowly turning dish | A faint dashed circle on the ground shows its range when selected |
| Shield tower | Short pylon with a floating ring | `shield` colored dome outline over its radius, 15% alpha, brighter rim |
| Watchtower | The tallest object on the map, 4 high, at the exact center | Neutral grey until held, then its beacon and a wide ring on the ground take the holder's color |
| Rocks (if enabled) | 3 to 5 faceted boulders per cluster | Ground colors lightened by 10%. Never team colored, never glowing. |

### Ground, rings and zone tinting

- **Rings.** Four tints from the ground palette, each bordered by its ring line color. In Step B the ring borders are thin emissive strips set slightly into the ground.
- **Watermarks.** Each ring carries a sparse pattern of the unit shape it spawns, at 6% white, as the style guide already says. This teaches ring-to-unit with no text.
- **Territory tint (new proposal, open decision V3).** The ground within about 14 world units of a bunker takes a soft wash of its owner's color at 10% to 14% alpha, fading at the edge, with borders blending where two owners meet. **[Judgment]** This is the single cheapest way to make "who controls the map" readable in a thumbnail, and it supports the "map control is power" pillar. It is display only and changes no rules.
- **Crystals.** Faceted gems, 1.2 wide, floating and slowly rotating, with a soft glow pool on the ground in their color. Purple crystals are 1.5 times larger and have a brighter pool. A collected crystal pops into 8 shards that fly to the collector.
- **Fog of war.** Explored but not visible: ground desaturated by half and darkened 55%, structures shown as last seen, no units. Never seen: `#05070B` at 92%. The fog edge is soft over 1.5 world units. Fog must not swallow the nuke warning: warnings draw above the fog.

### Projectiles and combat effects

Loudness follows the salience order in the style guide. Durations are **[Judgment]** starting values.

| Event | Effect |
| --- | --- |
| Trooper shot | Thin 0.6-long streak in the light team color, 80 ms travel. No impact effect beyond the hit flash. |
| Raider shot | Two short streaks side by side. Same budget as the Trooper. |
| Brute shot | A slower, fat round dot with a short trail. On hit, the target gets the `slow` tint and frost ticks at its base for the slow's duration. |
| Sniper shot | Instant thin bright line from barrel to target, full length, fading over 180 ms, with a small muzzle flash. This should be the most recognizable routine shot. |
| Howitzer shot | Shell that arcs (rises and falls, with a shadow that travels the ground), 0.8 s flight. Impact: flash, an expanding ring out to the splash radius over 250 ms, 12 debris particles, scorch mark. A faint target circle shows on the ground during flight so players can learn to dodge. |
| Hit | Target flashes white for 50 ms and is pushed 0.05 world units along the shot direction, returning over 100 ms. |
| Counter hit | Add a 4-particle spark in the attacker's color and make the flash 80 ms. |
| Death | The piece pops: it scales to 120% for 40 ms, then breaks into 6 to 10 faceted shards in team color that fly outward 1 to 2 units and fade over 400 ms. A small scorch mark fades over 10 s. |
| Kill reward | Gold "+N" as in the style guide. |
| Bunker destroyed | Three staggered explosions over 600 ms, large shards in team color, a shock ring 8 units wide, screen shake if it was yours, and a permanent crater for the rest of the match. The territory tint drains away over 1 s. |
| Spawn | The new unit rises out of the bunker roof over 150 ms with a thin expanding ring. |

### The nuke

The nuke is the loudest event in the game. **[Spec]** gives a 3 s warning visible to all.

| Time | What the player sees |
| --- | --- |
| 0.0 s (launch) | A `danger` ring appears at the full blast radius, above fog, with a filled center at 12% alpha that is darkest in the middle (showing that damage falls off toward the edge). A siren plays. The minimap shows the same circle. |
| 0.0 to 3.0 s | A second ring shrinks from the edge to the center over the 3 s, so time left is readable without numbers. Large numerals 3, 2, 1 sit at the center. The ring pulses faster each second. A thin vertical beam of light marks the center so it is visible from far away. |
| 3.0 s (impact) | White screen flash at up to 35% alpha for 80 ms. A `nukeCore` fireball grows to 40% of the radius in 150 ms. A shock ring runs to the full radius in 400 ms with an ease-out. Units killed are thrown outward as shards. |
| 3.0 to 3.5 s | Screen shake, starting at about 0.6 world units and decaying to zero. Other sounds duck by about 6 dB for 500 ms. |
| 3.5 to 6 s | `nukeFire` embers rise and fade. Smoke column in dark grey, low alpha. |
| After | A large scorch crater with faintly glowing cracks that cool over 60 s. |

A "reduce flashing" option in settings removes the white flash and halves the shake. **[Judgment]**

## 8. Game feel

**[Researched for the technique, Judgment for the numbers]** One developer source suggests hit stop of 40 to 60 ms and shake under 120 ms for ordinary impacts. An RTS cannot freeze the simulation for one hit among hundreds, so:

- **No hit stop in the simulation, ever.** The headless runner and the game must stay identical.
- **Per-unit feedback instead.** Hit flash, the small push, and the death pop carry the feel of impact.
- **Shake is rare.** Only the nuke, your own bunker dying, and (at one fifth the strength) a Howitzer shell landing on screen. Always an eased decay, never random jitter.
- **Anticipation and follow-through.** Units squash 10% along their facing for 40 ms when they fire. Barrels recoil. Bunkers dip when they spawn.
- **Sound follows the same order as visuals.** See the style guide's sound section.
- **Stop when it reads.** If a 200-unit fight is hard to follow, remove effects from the bottom of the salience list first.

## 9. Zoom tiers

**[Researched: Planetary Annihilation's close, medium and far zoom tuning. Judgment: the thresholds.]**

| Tier | Pixels per world unit | What changes |
| --- | --- | --- |
| Close | 20 to 32 | Everything. Barrels, markings, bevel highlights, all particles. |
| Normal | 9 to 20 | The default. Full pieces, shadows, routine shots as streaks. |
| Far | 5 to 9 | Units become flat team-color shapes with no side faces or barrels and are drawn no smaller than 6 pixels. Routine shots are hidden. Deaths become a single flash. Territory tint and ring colors get 30% stronger, because at this zoom the player is reading the map, not the fight. |

## 10. UI style

The HUD layout is **[Spec]** and stays. This is the look. **[Judgment]**

- **Feel:** calm, dark and flat, so the board is always the brightest thing. Panels are `#0D1117` at 85% with a 1 pixel border at 10% white and 8 pixel corners. No gradients, no bevels, no glow on panels.
- **Type:** one typeface for everything. Use the system UI font stack to keep load time at zero, with tabular numerals for minerals, supply and timers. If a custom face is wanted later, pick one condensed sans and keep the file under 30 KB.
- **Sizes:** nothing under 13 pixels. Minerals and supply at 20 pixels. Buttons at least 48 pixels square.
- **Icons are the pieces.** Every unit icon is that unit's top silhouette. The bunker button shows the bunker with the emblem of the ring under the cursor. A player who has looked at the board has already learned the icons.
- **Color has fixed meanings.** Blue is you. Gold is minerals and cost. Red is danger or "cannot". White is selection. Team colors appear in the HUD only next to a player's name or on the minimap.
- **Buttons:** hotkey in the top left corner as a keycap, cost in gold at the bottom. Hover lifts the border to 30% white. Press scales to 96% for 60 ms. Unaffordable buttons dim to 45% and show the shortfall in red.
- **Start screen:** the live board, slowly panning, with AI armies fighting behind one large blue Play button. The game sells itself with motion before the first click.
- **Minimap:** ring colors, territory tint, units as team-color dots, nuke circles in red, a white frame for the camera.

## 11. What this direction needs from the renderer

For the renderer and performance threads. None of these is exotic. The direction was chosen partly because its demands are small.

| Need | Detail |
| --- | --- |
| Many copies of few shapes | Up to about 1,000 unit instances from 6 shapes, plus under 100 structures. Per instance: position, facing, team color, flash amount, scale. In WebGL this is instanced drawing with a handful of draw calls. |
| Tiny geometry | 30 to 150 triangles per unit, about 300 per bunker. At 800 units that is roughly 50,000 triangles, which is very little. Shapes are built in code, so there are no model downloads. |
| One light, no shadow maps | Flat (per-face) shading from one key light plus a constant fill. Shadows are blob sprites. |
| Team color safety | Lighting must be clamped so top faces stay within 85% to 100% of the flat team color. |
| Ground in one pass | Ring tint, facet variation, watermarks, territory tint and fog can all be one ground shader or one cached layer, updated only when territory or fog changes. |
| Additive particles | 2,000 pooled particles and 64 floating texts, as already budgeted in the style guide. |
| Bloom that can be turned off | A half-resolution bloom on effects only. The game must look complete without it. A low quality mode drops bloom first, then shards, then shadows. |
| Decals | Scorch marks and craters, capped (suggest 200), oldest fade first. |
| Fixed camera | Top-down for Step A. For Step B a fixed tilt with pan and zoom, and correct picking and box selection on the ground plane. |
| Load time | Stay near the .io benchmark: playable within about 5 seconds, core download under 5 MB. No texture atlases are required by this direction. |
| Simulation untouched | Everything here is display only. The headless runner must not depend on any of it. |

If the renderer stays Canvas 2D, Step A is the whole plan: side faces and blob shadows cost two extra fills per unit, which the build's existing batching by color should absorb. That cost is an estimate and should be measured at 800 units before it is accepted.

## 12. How to check the look

Run these on a real screenshot of a 200-unit fight and an 800-unit fight before calling any visual change done.

1. **Desaturate test.** In greyscale, can you find the armies, the fight, and your bunkers within a second?
2. **Thumbnail test.** Shrink the screenshot to 320 pixels wide. Can you still tell who holds which part of the map?
3. **Squint test for unit types.** At default zoom, can you count roughly how many Snipers are in an enemy blob?
4. **Color vision test.** Chrome DevTools, Rendering panel, "Emulate vision deficiencies", all three types. Can you tell all four teams apart?
5. **Stranger test.** Show one still to someone who has never seen the game for five seconds. Ask what the game is and which color is winning.
6. **Frame time.** The 800-unit scene holds 60 fps on the performance thread's target machine with all effects on.

## 13. Suggested build order

1. Team colors: switch to the colorblind-safe set and stop using red for a team. Smallest change, immediate gain.
2. Ground palette lift, facets, and blob shadows.
3. Step A unit pieces (top face, side faces, markings) for all six units and the bunker.
4. Territory tint (if Noah approves V3) and far zoom tier.
5. Death shards, the Sniper line, the Howitzer arc.
6. The nuke sequence.
7. Step B (real 3D, tilt, bloom), only after the renderer thread decides and Step A has been judged in a real screenshot.

## 14. Open decisions for Noah

These are also listed in [../DESIGN.md](../DESIGN.md).

| # | Question | Recommendation |
| --- | --- | --- |
| V1 | Which art direction: neon flat (current), daylight low-poly, or Night Board? | Night Board, starting with Step A on the current renderer. |
| V2 | In real 3D, tilt the camera (about 60 degrees) or stay straight top-down? | Tilt, fixed, no rotation. Straight top-down hides the 3D. Decide after seeing Step A. |
| V3 | Tint the ground near bunkers in the owner's color? | Yes. It makes map control readable at a glance and changes no rules. |
| V4 | Replace the build's blue, red, yellow, green team colors with the guide's blue, orange, pink, yellow? | Yes, pending a color vision check of both sets. |

## 15. Uncertainty and reflection

What I am confident about: bright team-colored shapes on a dark quiet ground is the right base for 800 small units, glow should be rationed, and unit type must come from shape and size. Several independent sources agree on these.

What I am less sure about:

- Whether Night Board looks clearly better than polished neon in a real screenshot. The sheet suggests it does, but the sheet is a static sketch of seven units per group, not 800 units in motion. Step A exists to answer this cheaply.
- Whether side faces and shadows add clutter in dense blobs. If they do, the fix is to shorten heights or drop side faces for Troopers only.
- The tilt angle, effect durations, tint strengths and zoom thresholds are starting values, not tested ones.
- The reference lessons lean on a small number of interviews, two of them over fifteen years old, and on my memory of games I could not open here.

What I would do differently with more time: build Step A as a throwaway branch, capture real 200-unit and 800-unit screenshots in all three directions, and let Noah pick from pictures instead of from a document.

## 16. Sources

- Bad North interview with Oskar Stålberg and Richard Meredith: https://medium.com/subpixelfilms-com/a-minimal-brand-of-madness-oskar-st%C3%A5lberg-and-richard-meredith-on-the-development-of-bad-north-514d5cf1a7a1
- Bad North overview, 80 Level: https://80.lv/articles/bad-north-cure-minimalistic-rts-with-vikings
- Planetary Annihilation art preview, GameSpot (Jon Mavor quotes): https://gamespot.com/articles/planetary-annihilation-and-the-art-of-robotic-war/1100-6419799/
- Blizzard StarCraft II art panel report, GameSpot, 2007: https://www.gamespot.com/articles/blizzard-talks-starcraft-ii-art-design/1100-6171176/
- How Valve makes art to enhance gameplay, Game Developer, 2008: https://www.gamedeveloper.com/art/in-depth-how-valve-makes-art-to-enhance-gameplay
- Unit design, clarity of roles, Wayward Strategy: https://waywardstrategy.com/2018/05/17/unit-design-clarity-of-roles-and-redundancy/
- Designing alien units, Stardock dev journal: https://www.stardock.com/games/article/487404/dev-journal-designing-alien-units
- Lessons from 7 years of .io games, Nathan Flurry: https://gitnation.com/contents/lessons-from-7-years-of-io-games-what-works-what-doesnt-work-where-to-go-from-here
- UX lessons from .io games, UX Planet (figures unsourced): https://uxplanet.org/back-to-basics-what-ux-lessons-can-ux-designers-learn-from-io-games-c72f7eff60fa
- How to make low poly look good, Pontus Albrecht: https://gamedeveloper.com/design/how-to-make-low-poly-look-good
- Low-poly 3D style guide for small teams, Bugnet: https://bugnet.io/blog/low-poly-3d-a-style-guide-for-small-teams
- Creating visual interest in low-poly artworks, 80 Level: https://80.lv/articles/creating-visual-interest-in-low-poly-artworks
- Juice that matters (hit stop, shake, particles, audio), developer blog: https://molbv.github.io/blog/2025-06-24-juice-polish.html
- Northgard visual design analysis (secondary, no numbers): https://halabaojia.pages.dev/collection/20260211-northgard-visual-design-analysis
