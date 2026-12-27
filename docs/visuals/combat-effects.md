# Combat effects

Weapon shots, hits, the nuke, and what battles leave on the floor. Everything here only draws: when a shot does its damage, what it hits and how far a blast reaches come from the simulation and match the original game.

**Rule:** shape says which weapon, team color says whose it is, and nothing glows unless it was just fired or hit.

Most guns hit the moment they fire, like the original. Only a Brute's round and a Raider's charge really fly. For the others the streak below runs to the target in `FX.quick` seconds, about three frames, so that players see who shot whom. The damage is done before it gets there.

| Weapon | In the air | Where it lands |
| --- | --- | --- |
| Trooper | Three short dashes in a row | Small pop, two sparks |
| Raider | Two bolts side by side | Two small pops |
| Raider at a building | A charge thrown in an arc | Small fireball, smudge |
| Brute | One fat round with a smoke trail | Bigger pop, ring of pushed air, smoke, smudge |
| Sniper | Hairline along the path, faint at the gun and strongest at the hit, that runs out toward the hit | Sparks out of the far side |
| Sentry turret | Twin bolts | Pop, sparks |
| Howitzer | Deployed: a faint arc from gun to target, which shows who fired. Packed: nothing, its muzzle flash is big enough | Its own blast |
| Nuke | None: it lands at once | Fireball and mushroom of smoke; a shock ring in the owner's color that stops at the true edge of the blast; a burn that is darkest where the damage was highest |

**Paths of shots** (`FX.trail`): the end at the gun is faint and goes first, so the hit is the last thing to be seen. An even line that hung in the air weighed more than the fight around it, and stayed when its target had already fallen or walked on.

## Where things are

- `src/render/three/combat/style.ts` (`FX`): every number. The Howitzer's are in `forge/siege/look.ts`, muzzle flashes in `forge/units/style.ts`, and light on the floor in `ARENA.flash`.
- `kit.ts` (`FxKit`): smoke, fire, dust, sparks, rubble, rings and ground marks, one draw call each. Use it for any new effect. Check `ready` first, because its pictures load late.
- `weapons.ts`: shots and hits. `nuke.ts`: the nuke. `casings.ts`: spent casings, moved by the graphics card, so they cost nothing per frame.
- Canvas 2D fallback: `drawProjectiles` in `drawUnits.ts`, with the shots that hit at once from `Effects.shots`, and the `nukeBlast` case in `game.ts`. It has shot shapes and the nuke burn, but no casings or small smudges.

## Keeping the floor quiet

- Small smudges: one per patch of floor (`FX.scuff.cell`). A new hit renews it, so long fights cannot turn the floor black. Gone after 24 s.
- Casings: at most 400, gray. They are gone after 7 s, because brass that stayed for half a minute made every battlefield look littered. They are not drawn when zoomed far out.
- Nuke burn: 80 s, fading over the last 62, and never so dark that the lines of the tiles are gone (`FX.nuke.burn`). The same goes for all marks (`FX.marks`): however many lie on each other, the floor gets no darker than `soot`.
- Nuke smoke (`FX.nuke.smoke`): thin after about a second and a half, gone after two, so players see what survived. Check it with the `nukeview` scene: Howitzers stay in the middle and fresh soldiers walk in.

A reward number starts above the spot (`FEEDBACK.reward`, `lift`), so it never covers the fall it is about. A nuke shows one reward number for all the soldiers it killed (`Game.addNukeReward`). Howitzers, Builders, buildings and crystals keep a number of their own, in the color of who earned it, and both partners see it (`Game.showEarned`), as in the original. The partner's is smaller and has their name in front, "Aqua +500": the two blues are so close that a test player took their partner's minerals for their own for 14 minutes. The small number over a soldier is for its killer alone. Sizes and times: `FEEDBACK.reward`.

Shots, trails and marks are drawn only where the player can see. The nuke is the exception: everyone is told about it, so everyone sees it.

Three sizes of violence, and they must never be mixed up: a rifle hit is a small pop, a shell is a fireball with smoke (`LOOK.hit` in `forge/siege/look.ts`), a nuke fills the screen. The nuke's ring is thin on purpose: it tells how far the blast reached, and the fire is what you look at. It is pressed air, so its strength varies along the way and it trails off inward; an even, opaque line with a tinted disc inside looked like something drawn over the game (`FX.nuke.shock*`). It never gets thinner than a pixel, so it still shows when zoomed out.

Smoke is lit from the upper left like everything on the board (`FX.smokeLight`), whichever way its picture is turned. Without that it looked like flat grey fog. It is a cool charcoal, never brown: brown smoke reads as dirt, and Noah wants no grime.

Camera shake is for nukes and big blasts, is a short smooth sway, and is off for people whose system asks for reduced motion.

## Checking a change

`tools/arena-shot.cjs` scenes: `weapons`, `snipers`, `siegebunker`, `nuke:<frames after the blast>`, `nukeview`, `aftermath`. Add `FRAMES=60 EVERY=2` for a sequence. Shots last two or three frames, so look at a sequence, not one still.
