# Concept: fantasy grass board

An environment-only concept for Zone Control: the real 8x8 board with its four corner upgrade bays, built as grass tiles in a grounded fantasy style. Standalone scene, not game code. Requested by Noah on 2026-11-28 ("high quality three.js grass tiles, with different or distinct tiles for each layer ... a fantasy style zone control where it's archers as units and each layer changes their bow").

Renders are in the project files folder under `concepts/fantasy-grass/` (five labeled stills, a 10 second MP4 and a GIF).

## What is on the board

| Layer | Tile | What makes it read as its own piece |
| --- | --- | --- |
| Outer ring | Meadow | Tall, dry sage-to-straw grass, pale wildflower drifts, worn earth patches |
| Second ring | Deep grass | Denser, richer green, shorter, low bushes |
| Third ring | Moss glade | Short blue-green moss grass, ferns, mushrooms, mossy stones, lavender flowers |
| Center 2x2 | Ancient stones | One larger piece: flagstone circle with carved runes, four standing stones, an altar with a dim crystal |
| Corner bays | Fletcher's workshop | Plank deck in a stone curb, hut, bench with arrows, target, hay, fence, owner banner |

How the tiles stay cohesive (the Catan idea): every piece is the same kind of object, a soil slab with layered strata, a rounded lip and a dark groove around it, sitting in one carved wooden frame. The rings change grass height, density and hue, not material. The terraces also rise slightly toward the center (0, 0.07, 0.14, 0.24 units), so layers separate with a small step even when colors are close.

Color rules followed: muted, natural greens and straws, no saturated or toy colors, one warm sun and a soft sky light. The only glow on the board is the carved rune ring and the altar crystal in the center (muted teal, low strength), plus the gem on the center archers' magic bows.

Archers, for scale only: one small cluster per layer, each with its own bow. Shortbow in the meadow, longbow in deep grass, crossbow in the moss glade, magic bow (pale wood, floating gem) at the center. Blue team marches inward, red team holds the stones.

## Assumptions

- The center 2x2 is drawn as one larger piece rather than four tiles. In the game it is four tiles of the same ring, so this only changes the look. Easy to split if Noah prefers four pieces.
- The bays are workshops because the brief was "wooden workshop or stone plots" and archers suggested a fletcher. What the bay does in play is still an open question for Noah (D29).
- Units are drawn bigger than true scale relative to grass, as they are in the game.

## Performance notes (honest)

Numbers come from `renderer.info` in the headless container. The container renders with SwiftShader (software), so there is **no real-GPU frame time here**.

| Thing | This concept | `docs/visuals/performance.md` budget |
| --- | --- | --- |
| Draw calls per frame | 73 (includes the shadow pass) | 30 target, 100 hard limit |
| Grass blades | 336,010 (meadow 122,889, deep grass 126,002, moss 82,708, center 4,411) | no grass budget exists yet |
| Grass triangles | about 2.35 million (7 per blade) | none set |
| Total triangles | about 2.59 million | none set |
| Textures | 7 canvas-generated textures, the largest 2048 x 2048 | under 64 MB |
| Software render time | roughly 10 s per frame at 1280 x 720 | not meaningful for real hardware |

What this means:

- **Draw calls are fine for a concept but over the 30 target.** Everything repeated is instanced (one call per grass ring, per prop type, per bow type), so the count does not grow with unit count. In the game the props would merge further and most of the shadow pass could go.
- **The grass count is the real risk.** 336k blades and 2.35 million triangles is a lot for an integrated laptop GPU, and it is vertex work every frame because of the wind. I expect a game version to need about a quarter of this: the game camera is high and far, where blades are only a pixel or two wide, so most of the detail is wasted there. The scene takes `?density=0.25` to try that (about 84k blades). Options for the game, in order of what I would try: lower density with wider blades at the game zoom, chunk grass per tile so off-screen tiles are culled, fade blades out at distance and let the painted ground texture carry the color, or switch far tiles to shell layers. None of this has been measured on real hardware.
- Grass does not cast shadows (it only receives them), which keeps the shadow pass cheap.

## Run it

```
cd concepts/fantasy-grass
npm install
python3 -m http.server 8000   # any static server works
# then open http://localhost:8000/index.html?shot=overview&live
```

URL options: `shot=overview|layers|center|bay|beauty|video`, `live` animates the wind, `density=0.25` scales grass, `nolabel` hides the title bar.

Captures: `npm run stills` writes the five labeled stills to `out/`, `npm run video` writes 240 frames to `out/frames` for ffmpeg (24 fps, 10 s). The repo copy of the pan is `docs/visuals/concepts/fantasy-grass/slow-pan-wind.mp4` (compressed); the full-quality MP4 and a GIF are in the project files.

## Code map

`scene.js` is the whole scene. The `STYLE` block at the top holds every color, light and grass number. Sections: board and frame, tile slabs (soil shader), turf tops (one painted texture), center piece, grass (instanced blades, wind in the vertex shader), ground details, corner bays, archers, shots.
