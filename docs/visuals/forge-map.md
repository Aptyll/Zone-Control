# Forge map: Harrow Quarry

**Retired as a direction.** Noah rejected this look on 2026-12-22 and picked [Light Lines](arena.md) on 2026-12-24. It still runs behind `?art=forge`.

The map half of the opt-in "forge" art set. Open the game with `?art=forge` to see it; without that parameter nothing changes. It needs the three.js renderer (add `&renderer=three` on machines without a GPU).

Harrow Quarry is our own place: a flooded slate quarry cut into pine highlands. The board is 60 cast-iron-framed slabs standing in dark water, with machine docks in the four corners. The shapes, layout and markings were made for this project and do not follow any other game's map. Gameplay is untouched: same 8 x 8 grid, same ring rules, ground flat at y = 0.

## What each tile is made of

| Ring | Unit | Material | Why |
| --- | --- | --- | --- |
| Outer | Trooper | Split slate paving | Cool, plain, reads as "start here" |
| Second | Raider | Cast concrete pads | Lightest ring, open and fast |
| Third | Brute | Riveted iron plate | Heaviest and darkest |
| Center | Sniper | Stone setts with bronze arcs | Warm, and the arcs swing round the watchtower |

All rings share one cast-iron frame, so they read as pieces of one set. Each slab carries a painted stencil with the unit's shape and name, so a new player can see what a bunker there will spawn. Zoomed out, the word fades and the shape stays.

## Where things live

| Path | Holds |
| --- | --- |
| `art/forge/map/*.py` | Blender and numpy scripts that make every asset |
| `public/forge/map/` | The generated assets the game loads |
| `src/render/three/forge/map/style.ts` | Every look number: light, haze, water, tile tone, fog |
| `src/render/three/forge/map/` | Loading, shaders and instancing |
| `src/render/three/forge/lighting.ts` | Sun, shadow map and sky shared with the forge units |

## Rebuilding the assets

The scripts use Blender as a Python module, so no Blender window or install is needed:

```
python3 -m venv /opt/bl && /opt/bl/bin/pip install bpy numpy scipy pillow OpenEXR contourpy
cd art/forge/map
/opt/bl/bin/python textures.py      # shared surface textures, water ripples, pine bough
/opt/bl/bin/python terrain.py       # land, lake bed, and where trees and rocks stand
/opt/bl/bin/python walls.py         # quarry rock faces; run after terrain.py
/opt/bl/bin/python nature.py        # boulders, pines, grass
/opt/bl/bin/python structures.py    # bunkers, depots, towers, bays, quarry machinery
/opt/bl/bin/python tiles.py 1024 0,0   # one slab: ring 0, variant 0 (12 in all)
PACK=1 /opt/bl/bin/python tiles.py  # pack the 12 slabs
```

Slabs are path traced on the CPU and take a minute or two each at 1024. Use 256 for previews. Everything else takes under a minute per script. Scripts are seeded, so a rebuild gives the same map.

## Rules when adding to it

- Load `bpy` before `bmesh`, or the import fails.
- Props stay off the board. Nothing tall stands just south of it, because the tilted camera would put it over the play area.
- New models go through `Kit` in `kitlib.py` and are drawn by `KitLayer` or `Scatter`: one draw call per model, never one object per copy.
- Rocks and trees need a `far_` version. It takes over below `farZoom` and cuts the triangles in the full-map view.
- Hand-placed props are listed in `yard.ts`. `terrain.py` reads that list to keep loose rock out of them, so rerun it after moving a prop.
- Saturated color is reserved for teams and crystals.
