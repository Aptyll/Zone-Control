# Skins

Most skins are a finish that one unit type wears: Ivory Trooper, Frost Brute. A few are [special](#special-skins): armor of their own, such as the Knight Trooper. How skins are earned is in [../design/collection.md](../design/collection.md); this file is about how they look. Code: `src/render/three/forge/skins/`. Every number of a finish is in `finishes.ts` there.

Try one on your whole army in the real game: add `?wear=ivory` to the address, or any other name from `FINISHES` or `SPECIALS`.

## Rules

1. **The paint belongs to the team.** A finish may change the bare metal, the trim, the joints, how shiny the paint is, and lay a pattern of lighter and darker paint over it. It never changes the hue of the paint.
2. **The shape stays**, for a finish: same models, same animations. A special skin has its own shape within the limits [below](#special-skins).
3. **No glow**, like on every unit.
4. **Never harder to see than the standard look.** Dark plates make up for it with pale joints and trim. Large parts stay nearly grey, because a colorful metal looks like another team's paint from far away. At play zoom a finish gets quieter together with the standard look ([forge-units.md](forge-units.md#calm-at-play-zoom)), but in its own colors (`QUIET`): pale surfaces lose light and dark ones take some team color, so bronze stays bronze and black does not sink into the floor. Farther away more and more of the standard look comes back (`CALM`), and on the whole board every skin looks like the standard one.
5. **Computers wear the standard look**, and so does everybody without a choice.

## Check them

```
npx vite --port 5199 &
node tools/skins/check.cjs http://localhost:5199          # about three minutes; one zoom, such as 14, takes 25 s
```

Run it for a new skin, and also after every change to the standard units, their shading, the light or the team colors, because skins are measured against those. When the standard soldiers got darker at play zoom on 2026-12-25, pale skins that nobody had touched failed.

It draws every skin on every unit in every team color at the size and angle of a match, and compares them with the standard looks, in colors that weigh differences about as the eye does (OKLab):

| Number | Meaning | Limit |
| --- | --- | --- |
| team | Distance to the own standard color, next to the distance to the nearest opponent's. At 1 it would be mistaken for that opponent. | 0.8 |
| type | The same for the unit type, by where on the unit it is bright. | 0.8, and 0.9 above zoom 24, where the outline says it too |
| contrast | How much the unit stands out from the floor, next to the standard look. | 0.85, and 0.75 above zoom 16 |

A match starts at zoom 14 for every 720 pixels of window height: 21 on a 1080p monitor and 28 on a 1440p one. At the end the check names the skins that are closest to the standard look. They are safe, but a skin that nobody can see is no reward.

These limits are our choice; the real test is people playing. Partners wear two shades of one color, so the check does not tell them apart.

`tools/skins/lab.html` shows skins large and next to each other. Its options are at the top of the file. `WEAR=ivory,tiger,,onyx node tools/arena-shot.cjs ...` puts a finish on each player in any scene.

## How it works

Skins cost no draw calls, because the units of one type stay in one layer. Each unit carries the number of its finish (`iSkin`), and `dress()` in the unit's shader (`dress.ts`) repaints it from a small table. It reads off the baked textures what a spot is made of (plate, trim, joint or paint), so scratches, dirt and baked shadows all stay. Only glass looks the same in every skin, armor of its own included: a nearly black mirror, so that everybody keeps a face ([forge-units.md](forge-units.md#heads)). The `Baked` numbers there describe the textures of a model, and were measured from them. After a model was exported again, `python3 tools/skins/baked.py HEAD~1` says how far they moved.

Patterns are laid on from the side a surface faces, in the pose the model was built in, so they stick to the armor and need no new textures. They come from one file of 200 KB, which only loads when somebody wears a pattern.

`Wardrobe` keeps who wears what. It belongs to the view: the simulation knows nothing of skins, so they cannot change a match. `Game.dress()` fills it.

Measured with `tools/perf-scene.cjs` at zoom 14 with 804 units: 44 draw calls before and after, the same script time, and pixel for pixel the same picture while nobody wears a skin. The cost on a real graphics card is not measured.

## Special skins

A special skin is another model for one unit, and a legendary item. `SPECIALS` in `specials.ts` says whose each one is.

| Skin | Unit | What is new |
| --- | --- | --- |
| Knight | Trooper | A pointed helm with a plume of steel feathers, brass edges on polished plates, a shield on the back, pointed shoes, and a carbine with the hand guard of a lance |
| Hussar, "Knight Raider" in the game | Raider | Two knight's shields as wings, with a steel rim and two stripes; a helmet with a brow, a brass comb and a painted plume; layered shoulders and spurs |
| Bastion, "Knight Brute" in the game | Brute | A knight's shield as tall as the body, a great helm in a high collar, two chimneys built like castle towers, a painted plate over the whole back, and a cannon with the mouth of an old bombard |
| Lancer, "Knight Sniper" in the game | Sniper | A long knight's shield down the back with one broad pale chevron, a helmet that runs back to a point with a slit for one eye and a lens over the other, a steel belly plate that rises to a point, and a rifle built like a tournament lance, with a hand guard and a crown at the tip |
| Bombard, "Knight Howitzer" in the game | Howitzer | A castle on wheels: behind the gun a tower with pale battlements, a gate and a pennon, kite shields beside it, a row of shields along each side, a cannon of iron staves with brass hoops and a wide mouth, and a ram shaped like the face of a great helm |

The simulation knows nothing of it, so it must never look like anything else than its unit:

1. **It is the unit in other armor.** Same size, stance, movements, points where shots come from, and length of the weapon.
2. **It keeps what the unit is known by from above.** For the Trooper that is a pale ridge on a painted helmet, one painted and one bare shoulder, a painted pack and a long rifle. The plume is the pale ridge, and the shield is part of the painted pack. No cape, because a mantle is the sign of the Sniper. For the Raider it is a painted delta that spreads at speed, two jets behind it, and a pointed painted helmet. For the Brute it is a square painted body with two chimneys behind it, a small helmet, a large shield on the left and a thick barrel on the right. For the Sniper it is a kite: a painted helmet and collar, a mantle that narrows to a tail, small dark shoulders and a barrel longer than the body is tall. The shield is the mantle, so it is as slim as one: with a wide shield and bright shoulders the first Knight Sniper was as close to a Raider as to a Sniper (0.8 to 0.95 of 1). For the Howitzer it is a long low body with a painted nose and two painted plates beside it, two broad painted roofs with a thick gun between them, and two short painted legs when it digs in. The tower stands where the turret is widest anyway.
3. **As much paint as the unit has, in the same places.** The brass is dull and only a thin edge. Paint in its darker shade, or cut up into narrow blades, made the gold team look like the copper one on the first Knight Raider (0.97 of 1). Broad flat paint fixed it.
4. **At most 1.6 times the triangles of its unit** at each level of detail. A test checks it.
5. **From far away it is the plain model.** Under 11 pixels per world unit nobody can tell them apart, so the armor is not drawn there. A Howitzer is four times as long as a soldier, so its armor is drawn at any distance.
6. **No animal, from any distance.** Look at a group of them from above. The Raider's first wings were made of sword blades, and a group of them was a flock of blue birds. Round shields were moths, and a stud on a dark field was the eye on the wing of a butterfly. Straight edges, a steel rim and stripes look like armor. Five plates in a row across the back of the first Knight Brute were the rings of a caterpillar, and the same plate in two halves would have been a beetle. One solid plate looks like a Brute. Two thin stripes across the Knight Sniper's shield made it a striped fish; one broad chevron makes it a shield.
7. **Few and large shapes.** A match starts at 21 pixels per world unit on a 1080p monitor. The first Knight Howitzer was full of fine work and looked like the standard one there. What shows is a tower half as wide as the vehicle, five thick teeth with pale caps on a plain painted roof, and one broad arrow on the nose.

How it is drawn: every special skin that somebody wears is one more layer of units, with the shaders, the movements and the instance data of its unit. That is two draw calls, one of them for shadows. Its files, between 1.3 and 1.7 MB, are only downloaded when a player in the match wears it or somebody looks at it. Until they are here, and if they never come, the units wear the standard look. The studio waits for them: a picture stays empty, the crate does not fall yet, and on the Collection page the unit keeps its old look a moment longer.

Measured on 2026-12-25 with the check above at zoom 11, 14, 22 and 28, and in the heavy scene (`WEAR=knight node tools/perf-scene.cjs`, zoom 14, 730 units, all four armies in Knight armor):

| | Team, at most | Type, at most | Contrast, at least | More triangles |
| --- | --- | --- | --- | --- |
| Knight Trooper | 0.23 | 0.46 | 0.91 | 12% |
| Knight Raider | 0.40 | 0.34 | 1.06 | 3% |
| Knight Brute | 0.51 | 0.52 | 0.94 | 3 to 6% |
| Knight Sniper | 0.20 | 0.62 | 0.97 | 3 to 5% |
| Knight Howitzer (2026-12-26, zoom 9, 14, 22 and 28) | 0.19 | 0.44 | 0.97 | 7 to 11% |

Draw calls (42) and script time (3 ms for the view) stay the same as without. Not measured on a real graphics card. At play zoom a special skin keeps the color of its metal and most of its light (`FORGE_UNITS.calm.shapes`), and takes as much team color on top as the standard units. The Knight Howitzer keeps less of its light on hull and gun (`shapesHowitzer`), or its tower would not stand out from them.

### Add a special skin

1. Write `art/forge/units/<name>.py` like `knight.py`: `MOVES_LIKE` names the unit, bones, clips and named points come from its script, and `LOOK` changes the materials. `armor.py` has the shapes that all knights share: plates with an edge of another metal, layered lames, ridged shells, stripes, hoops and shields. Build it with `python export.py <name> --res 1024 --spp 6` ([forge-units.md](forge-units.md#pipeline)).
2. Look at it with `preview.py` from the camera of a match (`--view game`), and while it runs (`--clip run --t 0,.25,.5,.75`): large new parts like to cut through each other there. `python overlap.py <name>` finds such places in all movements in a second or two and says where to look. Then look at a group of them in the game.
3. Add it to `SPECIALS`, give it a picture of head and shoulders in `specialFace` (`studio/style.ts`), and a pose for its [portrait](#portraits) in `ARMOR` (`portrait.py`). `python turn.py <name>` makes the map that lets it turn its head there, and `python scars.py <name>` what a battle leaves on it, with the places in `MARKS` ([how](forge-units.md#portraits)).
4. Add it to `SPECIALS` in `src/collection/catalog.ts`, so that players can get it, and run the check above. While you work on its shape, `node tools/skins/check.cjs http://localhost:5199 11,14,22 <name>` checks this one alone in a few seconds; an export for that is good enough with `--res 512 --spp 1`.

A Howitzer is built by other scripts, in `art/forge/siege-tank/`, and `siege/tankModels.ts` draws it. Write the parts that look different like those in `bombard.py`; the wheels, the legs and all movements stay those of the standard one. `python build.py <name> --size 2048` makes all its files in about seven minutes (`--size 1024` in two, for a look), `python check.py <name>` lists parts that cut through each other while it digs in, and the lab shows it raised and recoiling (`&siege=1&lift=0.2&recoil=0.55`). It needs no map for turning its head.

## Add a finish

1. Add it to `FINISHES`. Start from a similar one, and look at it on all six units in the lab.
2. For a new pattern, write a function in `art/collection/patterns.py`, add it at the end of `PATTERNS` there and in `finishes.ts`, and run the script (needs numpy and pillow). A test checks that the two lists agree.
3. Run the check above.
4. Add it to the catalog, so that players can get it, and render its [portraits](#portraits).

## Portraits

The console shows a soldier in the skin its owner chose, and so do messages and tips. These pictures are rendered in Blender like those of the standard look ([forge-units.md](forge-units.md#portraits)): finer models, a face, better light. A test asks for one for every skin and unit in the catalog. For a new finish, or after changing the numbers of one:

```
npx tsx tools/finishes.ts /tmp/finishes.json        # the numbers and patterns of the game, for Blender
cd art/forge/units
python portrait.py --wear <name> --res 320 --spp 16   # all six units, about a minute each on two processor cores
```

- `--wear ivory,frost` does several, `--wear all --missing` everything that has no picture yet, and a unit's name in front (`portrait.py brute --wear frost`) only that one. `--res 160 --spp 8 --out /tmp/draft` is a quick look.
- `wear.py` there dresses the model. It is `dress.ts` once more for Blender: the same table, the same pattern file, laid on from the side a surface faces in the rest pose. **Change a rule in one and you have to change it in the other.** What is polished in the numbers is really polished here, so silver mirrors the hall.
- Every skin gets the seams, the bare corners and the scratches of the standard look (`closeup.py`). On a pattern the seams are only faint (`PATTERNED`), or nobody could read either of the two.
- The special skins have a pose, a lamp and calmer steel of their own (`ARMOR` and `CALM` in `portrait.py`), because their pale plates and plumes would be white in the light that dark armor needs. Pale finishes are toned down for the same reason (`PALE`).
- The strokes for destroyed buildings ([hud.md](hud.md#the-selection-panel)) are painted on every finish, but not on the special skins: their armor would need a flat place of its own in `COUNT` (`src/ui/decals.ts`).
- **On a sharp screen the opening and the results show them twice as large.** The browser makes that picture itself for a finish. A special skin needs a file of its own: `python portrait.py <unit> --large --res 320 --spp 16`, see [forge-units.md](forge-units.md#portraits).
- The files are in `public/forge/units/portraits/skins/`, about 24 KB each. A player only downloads those that somebody in the match wears.
