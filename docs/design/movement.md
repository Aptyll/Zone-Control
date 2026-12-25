# How armies move

> For anyone who touches `src/sim/formation.ts`, `src/sim/flowfield.ts` or the walking code in `src/sim/world.ts`. Numbers live in `GROUP` in `src/config.ts`. Tags are explained in [../DESIGN.md](../DESIGN.md).

## What we copy

The original has no movement rules of its own: its units walk the way every StarCraft II unit does. The map file holds only their speeds and sizes. So this page follows what players and developers have written about StarCraft II, and everything it cannot answer is judged by eye.

- **[Researched]** A group walks in a straight line along the shortest way on the ground, and arrives clumped up. The farther away the click, the later it closes up ([TL: concaves](https://tl.net/forum/sc2-strategy/245596-micro-tactic-concave-blinking?page=5), [TL: positioning](https://tl.net/forum/sc2-strategy/187892-positioning-formations-and-tactics), [Blizzard forum](https://us.forums.blizzard.com/en/sc2/t/new-move-command-reposition/16303)).
- **[Researched]** Moving units push friends who stand around idle out of the way ([TL: dynamic unit movement](https://tl.net/forum/starcraft-2/223889-dynamic-unit-movements-your-thoughts)).
- **[Judgment]** How dense the crowd is, how soon a soldier gives up, and everything else in `GROUP`.

## How it works

1. **Everybody gets a place of their own.** An order for a group goes through `gather`. The group becomes a ball around the click: whoever is in front stays in front, whoever is on the left stays on the left, and everybody stands as far from the middle as the soldiers inside need. An army that already stands in a ball moves over as it is, so even a tiny step moves everyone.
2. **One soldier stands exactly on the click.** So a group sent onto a crystal always picks it up.
3. **Next to a wall the ball moves over** until most of it stands in the open. Whoever would still stand in a wall gets the closest free place. From the middle of the group, every place is in a straight line.
4. **The way there is shared.** All soldiers of an order follow one flow field to the middle of the group. As soon as a soldier sees its own place, it walks straight there.
5. **A place that is taken is given up.** Soldiers from a rally point arrive one by one and all want the same spot. From 25 units away a soldier sees whether somebody stands on its place, and takes the closest free one on its side. That is how the crowd at a rally point stays a ball.
6. **Nobody pushes forever.** A soldier that has hardly moved for a second, with others standing all the way to where it is going, stops there.
7. **Attacking a building is different.** Its attackers get no places and never give up. They keep coming until the building is in range, so they end up all around it.

## Keep in mind when you change this

- Every browser in an online match computes this. Use `exact.ts`, never the clock or `Math.random` ([online.md](online.md)).
- `orderMove` takes two points. `goalX/goalY` is where the whole group is going, on open ground; `spotX/spotY` is this soldier's own place. Do not send a group with one `orderMove` per soldier to the same point: use `stopsAt`.
- Placing 200 soldiers costs about 2 ms and happens once per click, next to a bunker about 3 ms.

## How to measure it

`npm run movement` puts big armies into fixed situations and prints one line for each. It takes about three seconds. Run it before and after a change, and put both tables in your pull request.

| Column | Meaning | Good |
| --- | --- | --- |
| straight | How long an undisturbed walk takes | |
| half, all | When half of the army, and everybody, has stopped | Close to `straight` |
| off | Distance of the middle of the army from the click | Under 1. `corner` is sent into a wall, `siege` and `clash` end in a fight |
| detour | How much farther they walked than needed | A few percent |
| stuck, worst | Seconds spent walking without getting anywhere, on average and for the unluckiest soldier | 0 |
| pushed | How far soldiers who stand still are moved by others, per second | 0 |
| shooting | How many stand and shoot as time goes by | As many and as soon as possible |

Before and after giving everybody a place of their own (2026-12-25), 100 to 200 soldiers unless noted:

| Situation | Off the click | Everybody has stopped (undisturbed walk) |
| --- | --- | --- |
| Open ground | 19.8 to 0.0 | 19.0 to 16.4 s (16.3) |
| Mixed army of 200 | 28.2 to 0.2 | 19.9 to 19.4 s (15.7; Brutes are slower) |
| A small step | 8.6 to 0.0, nobody used to move | 1.9 s (2.2) |
| Bunker in the way | 18.0 to 0.0 | 12.8 to 12.7 s (11.4) |
| Through 80 friends who stand around | 17.8 to 0.1 | 16.5 to 19.1 s (12.0), but they now walk 18 units farther |
| Attack on a bunker | | After 20 s 128 of 150 shoot, before 97 |

## Known weak spots

- Around buildings the way still turns in steps of 45 degrees and hugs walls.
- Soldiers push through friends who stand and shoot, and shove them around. Some take four seconds to get through a crowd.
- Nobody has compared this side by side with StarCraft II running. The descriptions above are from forum posts, not from measurements.
