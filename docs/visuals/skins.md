# Skins

A skin is a finish that one unit type wears: Ivory Trooper, Frost Brute. How skins are earned is in [../design/collection.md](../design/collection.md); this file is about how they look. Code: `src/render/three/forge/skins/`. Every number is in `finishes.ts` there.

Try one on your whole army in the real game: add `?wear=ivory` to the address, or any other name from `FINISHES`.

## Rules

1. **The paint belongs to the team.** A finish may change the bare metal, the trim, the joints, how shiny the paint is, and lay a pattern of lighter and darker paint over it. It never changes the hue of the paint.
2. **The shape stays.** Same models, same animations.
3. **No glow**, like on every unit.
4. **Never harder to see than the standard look.** Dark plates make up for it with pale joints and trim. Large parts stay nearly grey, because a colorful metal looks like another team's paint from far away. The smaller units are on screen, the more of the standard look comes back (`CALM`), and on the whole board every skin looks like the standard one.
5. **Computers wear the standard look**, and so does everybody without a choice.

## Check them

```
npx vite --port 5199 &
node tools/skins/check.cjs http://localhost:5199          # about a minute; one zoom, such as 14, takes 25 s
```

It draws every finish on every unit in every team color at the size and angle of a match, and compares them with the standard looks, in colors that weigh differences about as the eye does (OKLab):

| Number | Meaning | Limit |
| --- | --- | --- |
| team | Distance to the own standard color, next to the distance to the nearest opponent's. At 1 it would be mistaken for that opponent. | 0.8 |
| type | The same for the outline of the unit type. | 0.8 |
| contrast | How much the unit stands out from the floor, next to the standard look. | 0.85, and 0.75 close up |

These limits are our choice; the real test is people playing. Partners wear two shades of one color, so the check does not tell them apart.

`tools/skins/lab.html` shows finishes large and next to each other. Its options are at the top of the file. `WEAR=ivory,tiger,,onyx node tools/arena-shot.cjs ...` puts a finish on each player in any scene.

## How it works

Skins cost no draw calls, because the units of one type stay in one layer. Each unit carries the number of its finish (`iSkin`), and `dress()` in the unit's shader (`dress.ts`) repaints it from a small table. It reads off the baked textures what a spot is made of (plate, trim, joint or paint), so scratches, dirt and baked shadows all stay. The `Baked` numbers there describe the textures of a model, and were measured from them.

Patterns are laid on from the side a surface faces, in the pose the model was built in, so they stick to the armor and need no new textures. They come from one file of 200 KB, which only loads when somebody wears a pattern.

`Wardrobe` keeps who wears what. It belongs to the view: the simulation knows nothing of skins, so they cannot change a match. `Game.dress()` fills it.

Measured with `tools/perf-scene.cjs` at zoom 14 with 804 units: 44 draw calls before and after, the same script time, and pixel for pixel the same picture while nobody wears a skin. The cost on a real graphics card is not measured.

## Add a finish

1. Add it to `FINISHES`. Start from a similar one, and look at it on all six units in the lab.
2. For a new pattern, write a function in `art/collection/patterns.py`, add it at the end of `PATTERNS` there and in `finishes.ts`, and run the script (needs numpy and pillow). A test checks that the two lists agree.
3. Run the check above.
4. Add it to the catalog, so that players can get it.
