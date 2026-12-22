# Stepped Board (training simulator concept 2)

Concept art only. Nothing here is used by the game. Images are in the project files under `concepts/simulator/stepped-board/`.

**Idea:** one matte gray material for the whole floor. Each ring stands one step higher and one shade lighter than the ring outside it, so the board is a shallow pyramid with the best ground on top.

| Ring | Unit (`RING_SPAWN` in `src/config.ts`) | Rim terraces | Symbol |
|---|---|---|---|
| Outer | Trooper | 1 | Circle |
| Second | Raider | 2 | Chevron |
| Third | Brute | 3 | Square |
| Center | Sniper | 4 | Diamond |

**Bunker:** a 6x6 armored block (same footprint as the game) with a team-color roof and the unit's symbol. The front is an open lift bay with a lit platform and guide lights on the floor. When a bunker takes a tile, the symbol leaves the floor and appears on the roof, and the tile gets a thin team-color line.

## Rebuild

Blender runs as a Python package, no Blender install needed (5.3.1 with Python 3.13 was used):

    python3 -m venv /tmp/v && /tmp/v/bin/pip install bpy numpy pillow
    /tmp/v/bin/python shots.py <outDir> [full,tiles,bunker,battle] [--draft]

`board.py` holds the geometry and every look number (`LOOK`). `shots.py` holds the four shots. Units are the merged forge models from `art/forge/units`.

## Know before building it for real

- These are offline Blender renders at the game's camera angle, not game captures. The soft shadows would need baking or a cheaper version in three.js.
- Steps are visual only. At 1.6 units high, a step hides about 0.9 units of ground behind it on the far side of the plateau.
- Rim terraces take up to 3.6 units off each side of a center tile. The game allows bunkers there, and a bunker would sit across them.
- The bunker always opens toward the camera so the lift stays visible, whoever owns it.
- The Sniper has no forge model yet, so it is missing from the shots. Crystals, the Howitzer and other structures were left out.
