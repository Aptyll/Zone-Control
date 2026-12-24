# Forge units: Trooper, Raider, Brute, Sniper, Builder

The unit models of the three.js renderer (add `?renderer=three` on machines without a GPU). They have been the default since 2026-12-24. Simple stand-ins from `models.ts` show until they have loaded.

The designs are original to Zone Control. References were used for craft (readability from above, value grouping, wear, animation weight), never as something to match.

| Unit | Silhouette from above | Where team color sits |
|---|---|---|
| Trooper | Pale helmet ridge, one painted and one bare metal shoulder, long rifle | Helmet, left shoulder, whole pack lid |
| Raider | Swept delta wing pack with two jets, running blades | Wing tops, helmet |
| Brute | Wide painted back with twin stacks, big tilted shield, arm cannon | Shield face, both shoulder decks and slabs, hatch, cannon arm |
| Sniper | A kite: pointed cowl, mantle narrowing to a tail, very long rifle | Cowl, mantle |
| Builder | Bulky backpack with a white cross, drawn 1.3 times larger | Helmet, shoulders |

## Pipeline

1. `art/forge/units/<unit>.py` holds the model, clips and named points (muzzle, thrusters), all built by script in headless Blender. Shared code: `kit.py` (plates, bolts, panels), `materials.py`, `rig.py` (trunk plus two-bone limbs).
2. `python export.py <unit> --res 1024 --spp 6` writes `public/forge/units/`. Use `--anim-only` after changing only a clip. It needs the `bpy` Python package; 5.3.1 was used, and three full exports took about 2.5 minutes in parallel on this project's container.
3. `src/render/three/forge/units/` loads and draws them. Every style number is in `style.ts` there.

Each body part is rigid and follows one bone. Bone matrices are stored per frame in a texture and read in the vertex shader, so an army of one type is one draw call plus its shadow. There are three levels of detail, chosen by zoom and a triangle budget.

## Looking at them

- Model viewer: run `npx vite --port 5199` and open `/art/forge/units/viewer.html`. Keys: 1 to 3 unit, i/r/f/d clip, l level of detail, t team.
- `node tools/forge-shot.cjs http://localhost:5199 out film` films the real game on a stepped clock. Other scenes: `lineup`, `close`, `march`, `fight`, `default`.
- `python hero.py out.png` makes the group beauty render.

## Measured (2026-12-22, software rendering container)

800 units on screen: 1.4 ms of script per frame for the view at zoom 5, 19 to 56 draw calls for the whole scene, 2.1 to 4.5 million triangles including shadows. [performance.md](performance.md) asks for 30 draw calls; the far zoom levels go over it. Frame rate on a real GPU is **not measured**.

## Readability from above

Judge changes at play zoom (14) and fully zoomed out (about 5), on a dark floor, not in close-ups. Bodies there are 5 to 25 pixels tall, so team color has to sit on surfaces that face up. `far` in `style.ts` lifts paint and metal as the camera pulls back, and `farTint` turns bare metal to the team color on the full board. Nothing on a unit glows. Health bar size and height are `healthBar` in `src/render/three/style.ts`; the fills are `HEALTH` in `src/render/palette.ts`.
