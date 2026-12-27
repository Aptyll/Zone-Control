# Forge units: Trooper, Raider, Brute, Sniper, Builder

The unit models of the three.js renderer (add `?renderer=three` on machines without a GPU). They have been the default since 2026-12-24. Simple stand-ins from `models.ts` show until they have loaded.

The designs are original to Zone Control. References were used for craft (readability from above, value grouping, wear, animation weight), never as something to match.

| Unit | Silhouette from above | Where team color sits |
|---|---|---|
| Trooper | Pale helmet ridge, one painted and one bare metal shoulder, long rifle | Helmet, left shoulder, whole pack lid |
| Raider | Swept delta wing pack with two jets, running blades | Wing tops, helmet |
| Brute | Wide painted back with twin stacks, big tilted shield, arm cannon | Shield face, both shoulder decks and slabs, hatch, helmet, cannon arm |
| Sniper | A kite: pointed cowl, mantle narrowing to a tail, very long rifle | Cowl, mantle |
| Builder | Bulky backpack with a white cross, drawn 1.3 times larger | Helmet, shoulders |

## Pipeline

1. `art/forge/units/<unit>.py` holds the model, clips and named points (muzzle, thrusters), all built by script in headless Blender. Shared code: `kit.py` (plates, bolts, panels), `materials.py`, `rig.py` (trunk plus two-bone limbs).
2. `python export.py <unit> --res 1024 --spp 6` writes `public/forge/units/`. Use `--anim-only` after changing only a clip. It needs the `bpy` Python package; 5.3.1 was used, and three full exports took about 2.5 minutes in parallel on this project's container.
3. `src/render/three/forge/units/` loads and draws them. Every style number is in `style.ts` there.

A special skin such as the Knight (`knight.py`) is built the same way. Its script says which unit it moves like, and takes bones, clips and named points from there, so only its shapes and textures are exported ([skins.md](skins.md#special-skins)). To see a model before exporting it: `python preview.py knight out.png --view hero,back,game --clip run --t 0,.5`.

Each body part is rigid and follows one bone. Bone matrices are stored per frame in a texture and read in the vertex shader, so an army of one type is one draw call plus its shadow. There are three levels of detail, chosen by zoom and a triangle budget.

## Heads

**One head for every distance** (2026-12-27). The soldiers in the arena have the heads of their [portraits](#portraits). Before that a head was a helmet with a dark bar in it, which is enough from above. But the same models also stand large in the collection, in an opened crate and behind the main menu, and there a critic noticed that they and their portraits had different heads. Only the heads and their glass were changed, in one pull request, so it can be taken back alone. The coordinator's call while Noah was away.

- **One script for both.** `kit.py` builds every head three times: finely for a picture (`fine`), coarser for the game, and coarser again for the game from afar (`lod`). `parts(close, near, far)` says into how many parts something round is divided. Bolts, extra plates, painted signs and the frames of the visors are left out from afar. A plate of the game has few edges, so it gets more rows from bottom to top than it seems to need, and a sign finds its height corner by corner: with less, the round helmets came through them in jagged lines.
- **What the game does differently, and why** (`if B.fine == 1`). The Trooper's head stands a little higher, because its collar hid half of the face from the height of the camera. The Brute's is a third larger, or it drowns between the shoulders. The Raider's side blades are lower: from in front they stood up like the ears of an animal. The Builder's hat has no ribs: from above they made it a striped ball, in steel and in paint. The rear plates of the Trooper's and the Sniper's helmets are painted instead of bare, because from above the helmet says whose soldier it is.
- **Glass is a dark mirror** (`glass` in `style.ts`): nearly black in every skin, so a soldier has a face in ivory and in bronze, too. In it lies one thin, pale line, the horizon of a hall that is not there. It shows even under the brim of a helmet, where nothing else would light the pane, and takes half of the player's color. It breaks where two panes meet and moves when the head turns, as in a real mirror. In one thing it is not real: it keeps its height on the pane from wherever the camera looks (`hang`). With a horizon at a fixed height the same soldier had a line in one menu, and in the next one, seen from a little further above, only bright corners. A broad or bright line looked like teeth. As the camera pulls back it fades away, because in a crowd it would sparkle.
- **From the camera of a match the soldiers look as before**, on purpose. The one difference to see is the Brute's: a painted helmet with a white crest where a gray lid was.
- Judge a head in the collection, at the height of its eyes, and then once more from above among others.

| Triangles | Close up | At play zoom | From afar |
|---|---|---|---|
| Trooper | 14,342 (was 13,166) | 2,908 (was 2,878) | 988 (was 978) |
| Raider | 13,362 (was 12,730) | 2,854 (was 2,858) | 970 (was 970) |
| Brute | 19,292 (was 17,352) | 3,478 (was 3,326) | 1,182 (was 1,130) |
| Sniper | 10,272 (was 9,168) | 2,400 (was 2,396) | 816 (was 814) |
| Builder | 9,532 (was 8,756) | 2,298 (was 2,178) | 780 (was 740) |

## Motion

Every number is in `style.ts`. All of it is view-only: the simulation never knows.

- **Runs** advance with ground covered, so feet do not slide. `STRIDE` in each unit's script sets how far one cycle goes; long strides keep the steps slow enough to read from above. Troopers jog with counter-turning shoulders, Raiders glide and weave with a skater's push, Brutes stomp, Snipers sprint low, Builders trot under a rocking pack.
- **Three poses at once.** Each body blends idle, run and fire, with separate weights for legs and upper body, so a unit can keep aiming while its legs run. The shoulders turn faster than the legs.
- **Lean** is a damped spring (`lean`, `leanBy`): forward into a start, back on a stop, into a turn, away from a hit. It grows with height, so feet stay planted.
- **Hits** (`hit`) flash and jolt at most once every 0.26 s, so sustained fire does not strobe. A Brute's shield also throws sparks. The Howitzer has the same in `siege/look.ts` (`rock`).
- **Deaths:** each type has its own fall. Bodies keep some of their speed, are pushed along by the last shot, and are thrown out of a nuke or a deployed Howitzer's blast (`thrown`). A body that meets a building drops at its wall.

## Health bars

`src/render/three/healthBars.ts` draws all bars in one draw call, laid out in whole device pixels so they stay sharp and do not shimmer. A grey strip marks what was just lost, then drains. Buildings get ten sections when the bar is wide enough. A building shows its bar when it is hurt, selected or under the mouse (`buildingBarShown` in `src/render/palette.ts`), or always, if the player sets "Health bars" to that. A building site has one bar, the pale one of the work below it. Its health grows with the work, so a health bar above it would say the same, and two bars at once made both test players of the sixth round guess which was which. It comes when somebody shoots at the site (`soundness`). Numbers are `healthBar` in `src/render/three/style.ts`.

## Portraits

`python portrait.py [unit ...] --res 320 --spp 16` in `art/forge/units` renders the console pictures of the units to `public/forge/units/portraits/<unit>.webp`, each in about a minute on two processor cores (`--res 200 --spp 6 --out /tmp/draft` shows what it will look like in 15 seconds). Pose, crop and camera are per unit in `SHOTS`. Each file holds two pictures side by side: the unit in neutral paint, and a mask of how much of each pixel takes the player's color. They are half as wide again as they are high (`WIDE`), so a soldier has both shoulders and does not end at the edge of a square. Small places show the middle of them. The browser tints it once per color, so one file serves every team and the color-blind friendly set. Render again after changing a model, and with it the [profile pictures](../design/collection.md#profile-pictures), which are built from the same models. The Howitzer's comes from its shipped model and baked maps, so render it again after the siege tank is rebuilt.

What makes them look good at 148 pixels, from many tries:

- **Worn steel, not plastic.** A critic called the first ones toys: wide round edges, one smooth paint and a thick varnish. So now a soldier wears satin plates over a dark steel body (`shell`), edges are tight (`SHARP`), and the armor has what only a closer look shows: seams, screws and vents (`panels.py`), paint that is gone along the corners and in a few scratches, bare metal under it, darker hollows and a little dirt that runs down (`closeup.py`). Stop before it looks like scrap: cold gray metal and never brown, because nothing here may look rusty.
- **A face.** People look for eyes first, so every picture is a head, close up, and the first thing in it is what the soldier looks through. It is the same one that the [models in the game](#heads) have, built finer: a dark visor over a light jaw for the Trooper, a pane like a beak for the Raider, a heavy helmet with a jaw for the Brute, a lens and a scope for the Sniper, a visor under the hat for the Builder. The parts for that are `facets`, `visor`, `lens`, `plate` and `studs` in `kit.py`. A visor cut out of flat panes (`facets`) reads as glass at any size, because the line in it breaks where the panes meet. A smooth one with a line across looked like a mouth at the size of a button. The Brute's head is even larger than in the game (`head`). Those of the Trooper and the Builder sit a little higher (`lift`), so that the collar does not hide the jaw, and get more light from the viewer's side (`fill`).
- **Glass mirrors the hall**: nearly black, with one sharp bright line where the horizon is (`PANE`). With a bright ceiling above that line it was half a pale pane, and no longer glass. It mirrors it as if nothing stood in the way, or the brim of a helmet would leave the pane black. It takes a little of the player's color.
- **One side of a face is lit**, by one warm lamp hanging beside it, and the other is not, but for a cool edge (`FACE`). Light from the front made toys of them, and a lamp that hung too close burned the near shoulder white. A vehicle and buildings have the lamp above them (`WHOLE`). The lamps hang relative to the picture and grow with it.
- **Polished metal needs something to mirror**, so it sees a bright band that lights nothing else (`MIRROR`).
- **Highlights stay white.** What the paint only mirrors is left out of the mask, so it keeps the color of the lamp instead of the player's. Without that the paint looks like plastic.
- **Finer models.** The units are built again with three times the segments and round bevels (`fine` in `kit.py`), so a helmet is round and every edge catches the light. None of that is in the game.
- **No brown.** Exhausts and tires are brown up close, which looks rusty, so they turn gray (`FINISH`, and `howitzer()`).
- **The face stands in the upper half**, because the name covers the lower quarter.
- **All heads are equally large and bright**, because the soldiers of an army stand side by side. The Brute's picture showed its whole broad body until 2026-12-27, and a critic measured a helmet 73 pixels wide beside the Trooper's 105, and 60% as bright. Now its helmet is as wide as the Trooper's and lit like it, and pack and shield run out of the picture. **Compare a new crop with the other three in one row**, not alone.
- **The game paints on two places**: the number on the Trooper's helmet, and a stroke for each destroyed building on the helmets of four kinds of soldiers ([hud.md](hud.md#the-selection-panel)). Their positions are in `src/ui/decals.ts`, in pixels of a picture 320 high. After a new pose or crop they have to be measured again, or the strokes hang in the air.

**Large ones for the opening and the results** (2026-12-27). There a soldier is up to 300 HUD pixels high, which is 600 real ones on a 4K screen or a MacBook, and a picture 320 high was blurred: the only soft thing on a sharp screen. `python portrait.py --large --res 320 --spp 16` renders those who can stand there twice as large (`portraits/large/`, about 80 KB and two and a half minutes each): five kinds in the standard look, and five in armor of their own. **Render them again whenever you render the normal ones.**

- They load only where the screen has the pixels for them (`LARGE` in `src/ui/portraits.ts`), and the small one is shown until then. In the console a picture is painted again with every hit, so it stays small there.
- A skin that is only paint has no large file. Its small picture says which color goes where, the large one of the standard look has the edges and lines, and `src/ui/sharpen.ts` puts both together in the browser, beside the game's own thread. So a new finish needs nothing more, and 100 files are not in the repository. What only the finish has, its pattern, stays a little softer.
- The marks of a battle are the small ones, enlarged. They have soft edges anyway.

**Buildings get the same treatment**: `npx tsx tools/building-shapes.ts /tmp/shapes` writes the shapes that the game builds in `src/render/three/arena/`, and `python portrait.py [name ...] --spp 40` in `art/forge/buildings` renders them to `public/forge/buildings/portraits/`, in the same two parts but as squares. Six take about four minutes on four cores, two at a time in three processes. The symbol on a bunker's roof is left out, because it depends on the tile.

- **The same worn steel** (`worn`): bare metal along the corners and in a few scratches, darker hollows, soft spots. Until 2026-12-26 they had one clean material and looked like models of buildings beside soldiers who had been in a war. The engraving of the armor was tried and left out: on a roof its seams look like paving stones, and the shapes of a building have their own.
- **Light from the upper left** (`STAND`), as on the board, so there is a bright side, a front in half light and a dark side with a cool edge. The brightest edge used to be on the right. A second lamp is only there for what a painted roof mirrors, or it would be one flat color.
- **They stand on something**: a floor that only shows its shadow, which runs out before the edge of the picture (`grounded`). `filledPart` in `src/ui/portraits.ts` leaves it out when a picture has to fill a place.
- **The Builder from head to foot** (`worker`) is made by the same script, from the soldier's own model and with the lamps of the soldiers' portraits, for the key of the second Builder. It stands among whole buildings there, where head and shoulders alone looked cut off.
- **The nuke** has a model of its own, `warhead.py`, made with the parts of the soldiers' kit, because on the board it is only seen for a moment and from afar. It keeps the lamps of a vehicle (`WHOLE`): it is in the air.

Every skin of the collection has such a picture, too: [skins.md](skins.md#portraits).

**Soldiers can turn their heads** in the console, although each is only one picture. `python turn.py [unit or armor ...]` writes a small map for each (`portraits/turn/`, 2 KB, two seconds): how far every spot of the head lies in front of the neck. A shader in the browser moves each spot by that times the angle (`Bender` in `src/ui/living.ts`), so the picture stays as sharp and as well lit as it was rendered. Around the head the map runs out softly over what lies behind it, but not over what stands in front, so nothing tears and the Sniper's scope stays where it is. It holds up to about 8 degrees. After changing a pose, a crop or a head, render its map again. A finish needs no map of its own, armor of its own does, and the Howitzer and buildings stand still.

**They show what a battle did to them** ([hud.md](hud.md#the-selection-panel)). `python scars.py [unit or armor ...] --res 320 --spp 32` in `art/forge/units`, and in `art/forge/buildings` with the shapes from above, `--spp 48` and without `--res`, renders each portrait twice, clean and battered, and saves what has to lie over the clean one to get the other (`portraits/scars/`, 24 to 43 KB). All seventeen take about a quarter of an hour on four cores. One file fits over every paint and every player's color. Armor of its own needs another, so does every building, and a test asks for them. Render it again after changing a model, a pose or a crop: marks that do not fit look like a ghost of the old picture.

- **The marks are painted flat and then thrown onto the model from the camera** (`Canvas`, `wound`): how deep, how bare, how black. So they dent, burn and lay bare the real surface, and the lamp of the portrait draws their edges. Where they are, and from when on each one shows, is in `MARKS`, in heights of the picture.
- **Nothing regular.** A gouge is deep where it began and ragged where it left. Cracks in a visor run out at different lengths and get thinner, and the glass between them is turned a little, so each piece mirrors something else. With even rays and rings it was a spider's web.
- **Glass breaks late**, with half of the health gone, so a cracked visor means trouble.
- **A building has holes, not dents.** Round dents with a bright rim looked like screws on a plate of this size. A shell leaves a black hole that shows at its lower edge how thick the plate is, with a bent rim and smoke above it (`hole`).
- **Soot needs more than you think**, because the lamps are strong. A little of it only looks like bad light.
- **Three pictures side by side and no transparency**: what lies over the clean one, how much it covers, and from when on it shows. With transparency the same file was twice as large, or soot had steps in it.

## Looking at them

- Model viewer: run `npx vite --port 5199` and open `/art/forge/units/viewer.html`. Keys: 1 to 3 unit, i/r/f/d clip, l level of detail, t team.
- `node tools/forge-shot.cjs http://localhost:5199 out film` films the real game on a stepped clock. `node tools/arena-shot.cjs http://localhost:5199 out walk` (with `FRAMES=120`), `blast` and `bars` film movement, a nuke and the health bars in the normal look. Other `forge-shot` scenes: `lineup`, `close`, `march`, `fight`, `default`.
- `python hero.py out.png` makes the group beauty render.

## Measured (2026-12-22, software rendering container)

800 units on screen: 1.4 ms of script per frame for the view at zoom 5, 19 to 56 draw calls for the whole scene, 2.1 to 4.5 million triangles including shadows. [performance.md](performance.md) asks for 30 draw calls; the far zoom levels go over it. Frame rate on a real GPU is **not measured**.

2026-12-24, after the motion work: 800 units fighting take 0.7 ms of view script per frame both before and after, and draw calls are unchanged (14 to 20).

## Readability from above

Judge changes at play zoom (14) and fully zoomed out (about 5), on a dark floor, not in close-ups. Bodies there are 5 to 25 pixels tall, so team color has to sit on surfaces that face up. `far` in `style.ts` lifts paint and metal as the camera pulls back, and `farTint` turns bare metal to the team color on the full board. Nothing on a unit glows. Below zoom 12, `farLook` gives each type its own pattern: Trooper with a short pale rifle, Raider a clean bright chevron, Brute bright blocks around dark gaps, Sniper one long pale line (its rifle is drawn thicker there; the body keeps its size). Check it with the `types` scene of `tools/arena-shot.cjs`. Bodies darken, lose most of their team color, and never lie more than `crowd` deep in one spot. Health bar size and height are `healthBar` in `src/render/three/style.ts`; the fills are `HEALTH` in `src/render/palette.ts`.

## Calm at play zoom

At the player's normal zoom a soldier is about 35 pixels, and pale metal next to team paint every two pixels made a crowd sparkle. `FORGE_UNITS.calm` darkens bare metal, softens the fine relief and lets metal that faces up take some team color, so a body is one mass of color with dark limbs. It is gone when the camera is close. Skins get quieter as well, but keep their own colors ([skins.md](skins.md#rules)), so a crowd in a pale one stays livelier: Ivory measures 1.2 times the standard look at zoom 21 and 1.3 times at 28, where it was 1.3 and 1.5 without that. A Howitzer gets much less team color on its metal, because with as much as a soldier it looked like blue plastic.

## Calm in a crowd

Soldiers who wait behind a full front line are turned up to 20 times a second by the simulation while they look for a gap. Drawn as it is, the crowd twitches. `FORGE_UNITS.steady` averages a heading that keeps jumping and follows one that lasts, as after an order, at once. Only the drawing changes.

Measure it with `node tools/motion-check.cjs <url>`. On 2026-12-25 it took a fight from 1.98 to 0.74 turns back and forth per soldier and second; marching stayed at 0.05. Smoothing their position as well was tried and dropped: 11% calmer in a fight, a little worse on a march.

## Hurt and dead

- A hit brightens the armor's own colors (`FORGE_UNITS.hit.paint`). White laid on top (`white`) hides the shapes and looks like chalk, so keep it near zero.
- How far each army stands out from the floor at zoom 14, blurred as in a glance (OKLab x100, brightest 8% of the spot where it stands; scene `armies` of `tools/arena-shot.cjs`): You 11.0, Rose 11.9, Crimson 12.2, Fern 13.1, Aqua 13.7, Copper 14.3, Amber 15.7, Jade 15.9. Tried on 2026-12-26 and dropped: more team color on bare metal (`calm.cover` 0.7) and brighter paint (`teamGain` 1.2). Together they lift blue to 12.0, which is hard to see, every other army except Crimson gains as much or more, and bodies lose their dark metal. Only a lighter blue would change the order, and team colors are Noah's decision.
- The dead turn to a cool gray within 0.4 seconds and are pressed toward the floor (`FORGE_UNITS.corpse`: `tint`, `flat`). They also turn to a dull color close to the tiles, without shine or dark creases (`floor`, `stone`): darker than the floor, a field of dead drew the eye before the living did. The gray leans to blue because the warm lamp turns a neutral one into rust. With more color left, a field of dead read as a live army, and yellow turned brown.
- At play zoom a Howitzer has a dimmed hull and a turret in the team color (`FORGE_UNITS.calm.howitzer`), so a row of them does not merge. From above, the turret is three broad plain plates and a hood over the shell drum, with nothing small on them. Keep it so: it is what makes a row of Howitzers countable.

## Team colors of the standard units

`node tools/skins/check.cjs <url>` also prints, for every standard unit, how far apart the two most similar opponents' colors are (a difference of about 2 is just visible). On 2026-12-25 at zoom 22 the closest pair in any color set was 8.1 on a Howitzer and 8.6 on a soldier. The calm shading of play zoom left soldiers equal or better and cost the Howitzer up to 11%. Sparing its paint from the dimming was tried and dropped: no gain overall, and the stripes came back.
