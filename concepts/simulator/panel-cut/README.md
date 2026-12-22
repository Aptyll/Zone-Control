# Panel Cut: concept 1 of the dim training simulator

A concept for Noah to compare with Stepped Board and Light Lines (2026-12-22). It does not change the game. An original design.

- **Tiles:** one matte dark material. Each ring has its own panel cut: plain (Troopers), slim diagonal grooves (Raiders), four thick plates around a hub (Brutes), nested squares (Snipers, center). Each ring is a small step lighter. A faint mark shows the unit.
- **Quiet floor:** the only color is a thin line in the owner's color around a tile with a bunker, and the upgrade bays' corner brackets.
- **Bunker:** a low armored block with one two-leaf door that slides into its shoulders, a ramp, and a team-color roof with the unit's mark.
- **Outside:** a narrow frame, then near black.

The scene runs the real `World` simulation with the forge infantry at the game's camera angle. Tile layout and sizes come from `src/config.ts`.

## Rebuild

```
python bunker.py                                     # needs the bpy, numpy and scipy pip packages; writes assets/
npx vite --port 5199                                 # from the repo root
node concepts/simulator/panel-cut/render.mjs http://localhost:5199 /tmp/out 2
python concepts/simulator/panel-cut/label.py /tmp/out <folder>
```

Look numbers are in `src/style.ts`, panel shapes in `src/floor.ts`, staging in `src/shots.ts`.

## Known limits

- The shots are staged. Door opening is posed, not tied to the spawn timer.
- The simulation spawns units toward the rally point, so the game needs a rule for which way the door faces.
- There is no Sniper model in the forge set, so none are shown.
- On the full board, units get a soft team-color pad so they can be seen at that distance. The game does not do this today.
- 13 to 25 draw calls per shot, shadows included, without HUD, fog or health bars. Speed on a real graphics card is untested.
