# Light Lines (simulator concept 3 of 3)

Concept only, 2026-12-22. The game does not use any of this. A dark satin training floor where each ring has its own thin inlaid line pattern, with a hangar bunker that opens toward the camera.

| Ring | Pattern | Symbol and unit |
|---|---|---|
| Outer | square grid | helmet, Trooper |
| Second | swept lines pointing at the board center | wings, Raider |
| Third | hexagons | shield, Brute |
| Center | range circles | crosshair, Sniper |

Each ring is also one small step lighter toward the center. A tile that holds a bunker gets a thin line in its owner's color.

## Rebuild the stills

From the repo root, after `npm ci`:

```
npx vite --port 5199
node concepts/simulator/light-lines/capture.cjs http://localhost:5199 /tmp/light-lines
python3 concepts/simulator/light-lines/label.py /tmp/light-lines /mnt/project-files/concepts/simulator/light-lines
```

`style.ts` holds the look numbers, `floor.ts` the board shader, `symbols.ts` the unit symbols, `bunker.ts` the hangar. Units are the merged forge infantry, and the battle runs the game's own simulation.

## Weak or unchecked

- The Sniper has no forge model yet, so its bunker is shown empty.
- Crystals, the center watchtower, health bars, Builders and Howitzers are left out.
- Figures inside hangars and the full-board armies are posed. In the game, units appear beside a bunker, not at a door, so the spawn point would have to move.
- The hangar always opens toward the camera, whatever side of the board it is on. Its back would hide the door otherwise.
- Only stills were made. Line shimmer while the camera moves, and frame rate on a real GPU, are not checked.
