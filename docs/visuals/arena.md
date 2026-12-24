# The arena: Light Lines

The game's normal look since 2026-12-24, picked by Noah from three training-simulator concepts. A dim, satin board that shows the zones and then gets out of the way. Units and team colors are the brightest things on it.

## Rules for changing it

- The floor stays quiet. No white, no rust, no scenery, no bright lines. Light appears only where something happens.
- The area outside the board is a thin dark frame and then nothing.
- The look never changes the rules. The simulation does not know about any of this.

## What is on the board

| Ring | Makes | Line pattern |
|---|---|---|
| Outer | Trooper | Square grid |
| Second | Raider | Swept lines that point at the middle |
| Third | Brute | Hexagons |
| Center | Sniper | Range circles and a cross |

Each ring is also one small step lighter than the one outside it. Every tile carries a faint symbol of the unit it makes. The same symbol is on the roof of a bunker built there.

- **Held tile:** a thin line in the owner's color around a tile with a bunker on it. If two players have a bunker on one tile, the older bunker keeps the line.
- **Bunker:** an open-front hangar. The two lights on its arms fill up until the next unit is ready. The door always faces the camera, because the tilted view hides a door that faces away.
- **Size:** buildings are drawn to their footprint in the simulation (`s.half`), so a balance change to a size needs no art change.
- **Leaving the hangar:** the simulation still places a new unit beside its bunker, as before. For its first second or so the unit is only *drawn* walking there, round the building, from the deck (`doorWalk.ts`), so spawn rules and timing are untouched. Shots and clicks in that time use the real position.
- **Plain first versions, waiting for proper models:** sentry turret, Howitzer building site, the pylons of an elite bunker, and the steam ring around the center (`src/render/steam.ts`).
- **Elite bunker:** a lit frame around the roof and swept fins on both sides. **Retired bunker:** the door is shut, its lights and arrows are off, and it goes dark.
- **Upgraded depot:** a dark strap with a lit arrow across the canisters.
- **Sentry turret:** a drum on four braced feet with twin guns that turn. **Howitzer building site:** a lift that brings the gun up out of a shaft as construction progresses.
- **Center steam:** rises from a floor grate on the exact line that blocks sight (`SIGHT_BLOCK`). The grate only exists in the three.js look. Units walk over it.
- **Team light at the feet:** a faint pool of team color under each unit. It gets stronger as the camera zooms out, so armies stay visible on the full board.

## Where it lives

| What | Where |
|---|---|
| Every look number | `src/render/three/arena/style.ts` |
| Floor shader (tiles, lines, bays, border) | `arena/floor.ts` |
| Buildings, crystals, watchtower, hangar apron | `arena/pieces.ts` |
| Symbols, shared with the 2D renderer | `src/render/symbols.ts` |
| Units | [forge-units.md](forge-units.md) |

The floor is one quad, and every kind of building is one instanced draw call. Nothing in the arena is downloaded. Only the unit models are (about 9 MB for all types and detail levels, in `public/forge/units/`).

The old quarry map is still behind `?art=forge`, for comparison. It only has stand-in models for the sentry turret and the Howitzer building site. See [forge-map.md](forge-map.md).

## Candidate bunkers (waiting for Noah's pick)

Noah, 2026-12-24: he does not like the conveyor belt (read as the ramp and arrows in front of the hangar), and the bunker has to show that units can go in and fire from inside. Three designs are in the game, off by default. Add one of these to the address:

| Address | Design | Where soldiers stand |
|---|---|---|
| `?bunker=pillbox` | Low armored fort with a roof in the middle | In the gap between roof and wall. They walk round to face the enemy. |
| `?bunker=courtyard` | Open square fort, new units rise through the painted pad | On a walkway behind the wall. They walk round to face the enemy. |
| `?bunker=towers` | Small keep with four gun nests | One per nest. They stay in their nest. |

- Models: `arena/bunkerDesigns.ts`. Soldiers: `arena/garrison.ts`. Drawing only: range, damage, room and timing are untouched.
- You see your own soldiers all the time. An opponent's show only while they shoot, so an enemy garrison cannot be counted in advance. This is a judgment, Noah has not been asked yet.
- Soldiers beyond the number of firing spots (7, 7 and 4) stay out of sight, but the count under the bunker includes them.
- Not done yet: elite and retired versions, and the Canvas 2D fallback. They wait for the pick.
- Stills and a clip: `/mnt/project-files/concepts/bunkers/`. Shoot them with `BUNKER=pillbox node tools/arena-shot.cjs http://localhost:5199 out manned entering empty`.

## Checking a change

```
npx vite --port 5199
node tools/arena-shot.cjs http://localhost:5199 out            # every scene
HUD=1 node tools/arena-shot.cjs http://localhost:5199 out opening siege:92 match:420
RENDERER=2d node tools/arena-shot.cjs http://localhost:5199 out board
```

## Measured (2026-12-24, software rendering container)

- Draw calls: 11 to 26 in play-like test scenes and 37 in the scene that shows every building at once. The budget in [performance.md](performance.md) is 30.
- Line shimmer: panning in eighths of a pixel at zoom 5.75 to 14 changes floor brightness by about 2 of 255 or less in 99% of the picture. The larger changes sampled were at bunkers.
- Frame rate on a real GPU is **not measured**.
