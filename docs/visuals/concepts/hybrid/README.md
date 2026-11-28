# Concept: hybrid, with Zone Control's own HUD

The fifth concept, made on 2026-11-28 after Noah compared the first four. It merges what he liked in each and swaps the generic HUD for one that follows Zone Control's own layout. Everything is real-time three.js rendered headlessly, not painted. Source: [`concepts/hybrid/`](../../../../concepts/hybrid/), separate from the game. Nothing in `src/` changed.

## The pictures

Labeled stills (title burned in at the top) are in [`labeled/`](labeled/); the raw 3200 x 1800 PNGs sit next to this file.

| Shot | File |
| --- | --- |
| Whole board, mid-game, a nuke warning live | ![overview](labeled/1-overview.jpg) |
| Battle close-up, about 220 units from three teams | ![battle](labeled/2-battle.jpg) |
| Nuke warning, builder selected | ![nuke](labeled/3-nuke.jpg) |
| Nuke impact | ![impact](labeled/4-impact.jpg) |
| 820 units from four teams at the center | ![stress](labeled/5-stress.jpg) |
| HUD: upgrades tab and scoreboard open | ![hud](labeled/6-hud.jpg) |
| HUD close-up: the bottom console | ![console](labeled/7-hud-console.jpg) |

Motion: [battle.mp4](battle.mp4) (14 s, 1280 x 720 plus title bar, 30 fps, 5.7 MB) and [battle.gif](battle.gif) (6 s around the nuke, 720 px wide, 12 fps, 5.5 MB).

## What Noah asked for, and where it shows

Noah's notes (2026-11-28): Night Board gets the minimap and unit readability right; neon vector's silhouettes make armies readable and fights engaging; the toy diorama has depth of detail; the holo-map is great. Then: no bright, saturated or toy-like look, no extreme neon, no bright lights everywhere, but keep neon's use of color and contrast. Tiles must read as distinct board pieces, subtly, like Catan. The HUD must look like Zone Control's.

- **Board of tile pieces (subtle, Catan-like).** Each of the 60 tiles is its own slab with a beveled top edge, sitting in a dark groove, inside a raised frame. The bevels catch the key light on the top-left edges and fall into shade bottom-right, so every tile reads as a separate piece without any bright line. Tile type shows through material and tone, using the game's own ring colors from PR 18: outer ring slate stone grain, second ring brushed steel in four plates, third ring riveted plum plating, center bronze tread plate. Every tile also gets its own small tone shift and an engraved border line. Corner upgrade bays are recessed one step lower with hazard stripes in the owner's color.
- **Muted world, team colors carry the contrast.** The board stays dark and low in saturation. Bloom only catches values above 1.0, which only shots, sparks, the nuke and the watchtower beacon write, and its strength is low (0.32). Ring borders are dim lights in the grooves, not neon tubes.
- **Silhouettes (from neon, kept thin).** Every unit and bunker has a 1.25 px rim in a lighter tint of its team color. The rim is a fixed number of pixels at every zoom, so units in a blob stay separate even at 800 units, and it stays under the bloom threshold so it reads as an edge, not a light. Fights get team-colored tracers and small spark bursts where shots land.
- **Depth (from the diorama, without the plastic).** A low key light gives long shadows. Bunkers and the watchtower cast real shadow-map shadows onto the tiles and onto units walking past. Units cast crisp shadows in their own true shape (their geometry flattened along the light). Pieces have a little more modeled detail up close: backpacks, jet pods, shoulder plates, scopes, tread hubs, hatches.
- **Holo layer (from the holo-map, dimmed).** One projected layer explains the board to a new player: each tile carries the name and silhouette of the unit it spawns ("RAIDERS"), crosses mark tile corners, bays are labeled, your rally line runs from your front bunker to the army, and the nuke warning is a red holo target with tick marks, a crosshair and a ring that closes in over the 3 seconds.
- **Minimap (Night Board's, on the real map).** The 8 x 8 tiles with ring tones, striped bays, bunkers as team squares, army dots, the watchtower, the nuke circle and the camera frame.

## The HUD

Layout and information follow the screenshot of Zone Control (the StarCraft II mod) that Noah shared. The art is our own: chamfered dark-glass plates with teal edges and bevels, the pieces' own silhouettes as icons, simple line glyphs, system fonts (Inter), and no portrait.

- **Bottom console** across the whole screen, tall under the minimap and the command grid, lower in the middle.
- **Bottom left:** a framed square minimap, the game clock above its right corner, an "Idle builder" button above its left corner, and three round minimap mode buttons (ping, territory, terrain).
- **Control-group tabs** above the center panel: 1 Army (count), 2 Bunkers, 3 Builder, 4 Upgrades (with "+3" when new upgrades are affordable), 5 empty. The active tab lights up.
- **Center panel** changes with the group. Army: name, unit count, kills, rank, a health bar, then a grid of every selected unit as its silhouette colored by its health (green, yellow, red), and type chips with counts ("Tab next type"). Builder: health, kills, rank, and a plain-language explanation of what just happened and what the builder does. Upgrades: the hovered upgrade in words (level, effect, cost, "applies to every Sniper at once") next to a table of every weapon and armor level as pips.
- **Unit preview** where the original has a portrait: the selected unit as a slowly turning 3D piece on a small holo plinth, drawn by the same renderer.
- **5 x 3 hotkey grid** at the bottom right with the key letter on every button, costs in gold and levels in teal, with ? / chat / ping / Menu above it. The army card holds Move (right-click), Attack-move (A), Stop (S) and Center (Space). The builder card holds Bunker (B), Depot (V), Sensor (C), Shield (X), Howitzer (Z), Builder (H) and Nuke (N, with a cooldown sweep). The upgrades card maps the keyboard: Q to T weapons, A to G armor, Z to B researches.
- **Top right:** minerals (with income) and supply, a Scoreboard button (F1), and the scoreboard itself in the HUD shot: bunkers, army, kills, upgrade levels and score per player.
- **Top center:** a red "Nuke incoming" banner with the countdown, only while a nuke is live.

## Honest tradeoffs

- **Draw calls.** The 3D scene alone is 23 to 30 draw calls in these shots (30 in the overview, where every bunker and crystal is on screen), which meets the 30-call target in `performance.md`. Post-processing adds about 18 (bloom about 13, plus SMAA, the vignette pass and output), and the HUD's unit preview adds 4 or 5, so a full frame is 45 to 53. That is under the 100 hard limit but over the 30 target. Cheaper options if we need them: a smaller custom bloom (about 6 calls) or dropping SMAA for FXAA (1 call). Measured with three.js `renderer.info` in headless Chromium (SwiftShader); calls are a property of the scene, so they do not depend on the GPU.
- **Frame time is not measured on real hardware.** This container renders in software. The scene does more per frame than the game's current three.js renderer: a 5 x 5 shadow-map lookup on the ground and on every unit, three procedural surface materials, and pieces with outline and shadow geometry (about 3 times the triangles, 245,000 at 820 units). I expect a mid-range laptop to handle it, but that is a guess until someone runs it on one.
- **Shadows are mixed.** Structures cast true shadow-map shadows (rendered once, since they do not move). Units cast flattened-geometry shadows, which look right on flat tiles but float slightly over the 0.8-unit grooves and never fall onto other units. Real per-frame shadow maps for 800 units would cost another pass of all unit draws.
- **Rims can merge in very dense blobs.** At the 800-unit zoom, same-team units touching each other share rims, so a blob still reads as one shape with lumps. Team colors stay clearly separate, which is what matters most for "who is winning".
- **The holo labels are baked into one texture** (4096 px). They are crisp at battle zoom and simply fade into texture at the full-map zoom. In the game they would need to follow live data (for example a captured tile) and be redrawn when it changes.
- **HUD content is staged.** Kills, rank, scoreboard numbers and upgrade levels are made up for the pictures; counts, health and the minimap come from the little battle sim. The army card has only four real commands today (the game has no hold or patrol), so most of its grid is empty sockets. Seven researches do not fit the 5 x 3 grid with the ten weapon and armor upgrades, so the card shows page 1 of 2.
- **Team colors** are the proposed V4 set (blue, orange, pink, yellow) slightly muted, not the game's current blue, red, yellow, green. Red is kept for danger, which the nuke warning relies on. Not yet checked with a color-blindness simulation.
- **Camera** uses the 55 to 62 degree tilt from open decision V2.

## Assumptions

- Unit names are the game's: Trooper, Raider, Brute, Sniper, Howitzer.
- Map: the game's 8 x 8 grid of 25-unit tiles with the four corner tiles as upgrade bays; a bunker spawns the unit of its tile's ring.
- The battle is a small visual simulation made for the pictures, not the game's simulation, and is not balanced.
- Builder bunker price follows D8 (300 + 50 per extra bunker), so 550 with six bunkers.
