# How armies move

> For anyone who touches `src/sim/formation.ts` (places), `src/sim/ways.ts` (ways around buildings), `src/sim/crowd.ts` (getting past each other), `src/sim/front.ts` (the front row) or the walking code in `src/sim/world.ts`. Numbers live in `GROUP`, `CROWD` and `FRONT` in `src/config.ts`. Tags are explained in [../DESIGN.md](../DESIGN.md).

## What we copy

The original has no movement rules of its own: its units walk the way every StarCraft II unit does. The map file holds only their speeds and sizes. So this page follows what players and developers have written about StarCraft II, and everything it cannot answer is judged by eye.

- **[Researched]** A group walks in a straight line along the shortest way on the ground, and arrives clumped up. The farther away the click, the later it closes up ([TL: concaves](https://tl.net/forum/sc2-strategy/245596-micro-tactic-concave-blinking?page=5), [TL: positioning](https://tl.net/forum/sc2-strategy/187892-positioning-formations-and-tactics), [Blizzard forum](https://us.forums.blizzard.com/en/sc2/t/new-move-command-reposition/16303)).
- **[Researched]** Moving units push friends who stand around idle out of the way, but not friends on Hold Position ([TL: dynamic unit movement](https://tl.net/forum/starcraft-2/223889-dynamic-unit-movements-your-thoughts)). Which unit can push which is a number in the unit's data ([SC2Mapster: Push Priority](https://sc2mapster.wiki.gg/wiki/Data/Units)).
- **[Researched]** Units steer around each other, and in the worst case they stop minding each other's size and pass right through ([TL: the mechanics of SC2](https://tl.net/forum/starcraft-2/132171-the-mechanics-of-sc2-part-1?view=all)).
- **[Researched]** It finds ways on a mesh of the open ground, not on a grid, so units walk in any direction and turn at corners. The posts refer to a talk by one of its programmers ([GameDev.net](https://www.gamedev.net/topic/624135-does-starcraft2-use-navmesh-a-or-grid-a-for-pathfinding/), [Sonar Avoidance](https://lukaschod.github.io/project-dawn-website/blog/sonar-avoidance)); we have not seen the talk itself.
- **[Researched]** In a fight, whoever has an enemy in range stops and stands firm. Those behind cannot push. They wait or walk around to the sides, so the front gets wider and wider ([TL: modeling an engagement](https://tl.net/blogs/347687-starcraft-math-modeling-an-engagement), [TL: stutter step](https://tl.net/forum/sc2-strategy/249141-what-is-the-importance-of-stutter-step), [Blizzard: unit positioning](https://news.blizzard.com/en-us/article/6640646/game-guide-unit-positioning)). See [the front row](#the-front-row).
- **[Judgment]** How dense the crowd is, how soon a soldier gives up, how wide a turn it makes, and everything else in `GROUP`, `CROWD` and `FRONT`.

## How it works

1. **Everybody gets a place of their own.** An order for a group goes through `gather`. The group becomes a ball around the click: whoever is in front stays in front, whoever is on the left stays on the left, and everybody stands as far from the middle as the soldiers inside need. An army that already stands in a ball moves over as it is, so even a tiny step moves everyone.
2. **One soldier stands exactly on the click.** So a group sent onto a crystal always picks it up.
3. **Next to a wall the ball moves over** until most of it stands in the open. Whoever would still stand in a wall gets the closest free place. From the middle of the group, every place is in a straight line.
4. **The way there is the shortest one: straight lines from corner to corner.** Four times a second a soldier looks for the farthest point it can walk straight to: its own place, the middle of the group, or the next corner. So it stops hugging a wall as soon as the ground ahead is open. If somebody stands at a corner, it goes around them.
5. **It only goes where it fits.** Every size of unit has its own map of walls. Infantry walks through the smallest gap between two buildings (2 units), a Brute needs 2.5 and a Howitzer 3. If there is no way at all, it walks up to the wall and stops.
6. **A place that is taken is given up.** Soldiers from a rally point arrive one by one and all want the same spot. From 25 units away a soldier sees whether somebody stands on its place, and takes a free one: close to the middle of the group, but rather on its own side than behind everybody else. That is how the crowd at a rally point stays a ball. If it is already as close to the middle as its place was, it stops right there.
7. **Nobody pushes forever.** A soldier that has hardly moved for half a second, with others standing all the way to where it is going, stops there.
8. **Attacking is different.** Attackers get no places and never give up. Each of them finds its own in [the front row](#the-front-row), so an attack on a bunker ends up all around it.
9. **Whoever stands where a building goes up walks off the site** at its own speed (`GROUP.leaveSite`). Before, it jumped up to 4.7 units in one tick. After two seconds nobody is left on it, not even in a crowd of 150, and from then on the building is a wall like any other.

### Getting past each other

Whoever walks looks 3 units ahead for anybody who stands there (`Crowd.way`):

1. **A small turn first.** If a turn of up to 60 degrees leads past them, it goes around. It stays on the side it picked, so it does not dither.
2. **Friends step aside.** If a small turn is not enough, it walks straight on, and idle friends make room. The walker is slowed down by this, so an army no longer carries an idle friend along.
3. **Some stand firm:** whoever shoots, whoever is on Hold Position, a Builder at work, a dug-in Howitzer, and every enemy who stands. Nobody moves them. A walker goes around them, back the way it came if it has to.
4. **Two who walk into each other both step to their right.** Before, two soldiers who came straight at each other pushed until one got a new order.
5. **Whoever is held up squeezes through.** A soldier that made less than 70% of its way in half a second walks right through its friends for a second, and until it is past them. That is what gets two squads through a gap that is one soldier wide, and a big Brute out of a crowd. It does not work on enemies, and not for soldiers who are after an enemy: they look for room in the front row instead. Friends who go the same way are left alone too, unless they are squeezing through as well. (Without that exception, two of them can push each other back and forth in front of a gap forever.)

### The front row

Whoever shoots stands firm, and nobody moves it. Those behind walk around to where there is room. That is how StarCraft II does it, as far as guides and forum posts describe it, and Noah chose it on 2026-12-25 (D36). Until then the second row pressed on until it was in range too, and pushed the first one forward by half a unit per second.

`FrontRow` in `src/sim/front.ts` finds the places:

1. **Straight on, if nobody who stands firm is in the way.** A soldier looks for its place four times a second, from 25 units before it is in range. While the place is still far away it looks less often, by half a tick for every unit that it still has to walk. In between it keeps correcting its course four times a second, past whoever stands in its way by then. (Without that they walk too far past the corner and turn back up to half again as often.)
2. **Otherwise around them, to the closest place from which it can shoot.** It follows the outline of the row on both sides, as if it rolled along those who stand there. So it never picks a place that it cannot walk to, and a front grows at its ends, into an arc and then a ring. A wall ends the row.
3. **Whoever is closer gets the place.** The others count it as taken and go on to the next one. A soldier changes sides only for a place that is 8 units closer, so nobody runs back and forth.
4. **Not at any price.** In a fight it walks along the row for at most 2.5 times as far as it still has to go straight on, plus 9 units. Without a limit two armies of 60 stretched over half the board. A bunker, a turret and a Howitzer stand for a while, so there it goes all the way around.
5. **No room: it waits behind the others,** and looks again about once a second. When somebody in front falls or walks on, the closest one within 5 units, waiting or walking, looks at once and steps in. With others right behind it, half of the gaps in a row of Troopers are closed within 0.6 seconds.
6. **Shut in by those who shoot, it squeezes out** between them.

Before and after (2026-12-25), averages of 12 fights and 6 attacks with slightly different starts:

| | Before: those behind push | Now |
| --- | --- | --- |
| 20 against 20 Troopers | 14 s, half are dead after 5.4 s, until then a soldier shoots 71% of the time | 14 s, 7.2 s, 64% |
| 40 against 40, mixed | 21 s, 7.3 s, 62% | 23 s, 10 s, 49% |
| 60 against 60, mixed | 24 s, 8.1 s, 57% | 27 s, 12 s, 41% |
| 100 against 100, mixed | 27 s, 8.7 s, 52% | 35 s, 16 s, 30% |
| 60 against 40, mixed: left of the 60 | 39 | 38 |
| 20 at a lone bunker | It falls after 63 s | 63 s |
| 40 at a lone bunker | 35 s | 37 s |
| 80 at a lone bunker | 22 s | 28 s: 52 Troopers fit around it, the rest waits |
| 150 of all types at a lone bunker (`siege`) | 135 shoot after 24 s | 77, which is all that fit |
| 40 at a bunker at the edge of the board, in a corner | 35 s, 65 s | 50 s, 84 s |
| 40 at the first of three bunkers in a row | 35 s | 72 s, because those at the ends shoot at its neighbors |
| 40 at a bunker with 15 guards | 42 s, 36 left | 49 s, 34 left |
| 40 at a bunker, one turret comes down as they arrive | 37 s, 37 left | 41 s, 36 left |
| The same with two turrets | 59 s, 25 left | 67 s, 22 left |
| 60 at a bunker with two turrets and 15 guards | 52 s, 33 left | 93 s, 17 left |
| How far shooting soldiers are pushed, 100 against 100 | 0.6 units per second | 0.02 |

- **Which type beats which has not changed**, with 20 and with 60 a side (`tools/duel.ts --only matchups`). But better soldiers count for more now, because fewer of the many weak ones can shoot at once. The interface says so with `STRENGTH.power` ([balance-testing.md](balance-testing.md#what-the-interface-says-about-strength)).
- **Even fights are still fair, but end a little less evenly:** the winner keeps 25% of its soldiers instead of 18% (2,400 fights of 24 against 24 each).
- **A bunker that is well defended costs more to take**, because fewer attackers shoot at the same time. (The first measurement for D36 said that 40 soldiers cannot break one behind two turrets any more. Those turrets never burned out. In a match they are gone after a minute.)

**Tried and left out:** only when they attack a building, soldiers behind the front row went to the closest room beside it, while in fights they went on pushing. It is not how StarCraft II does it, and it cost more soldiers in front of turrets.

## Keep in mind when you change this

- Every browser in an online match computes this. Use `exact.ts`, never the clock or `Math.random` ([online.md](online.md)).
- `orderMove` takes two points. `goalX/goalY` is where the whole group is going, on open ground; `spotX/spotY` is this soldier's own place. Do not send a group with one `orderMove` per soldier to the same point: use `stopsAt`.
- `walkTo` is for everything that is not a move order: chasing, building, getting into a bunker. It needs no preparation and may get a new point every tick.
- Placing 200 soldiers costs about 2 ms and happens once per click, next to a bunker about 3 ms.
- `ways.ts` grows a tree of corners from the goal outward, only as far as somebody asks, and everybody with the same goal shares it. On open ground nothing is computed. The whole tree costs about 0.4 ms with 30 buildings and 2 ms with 100. A new or lost building throws all trees away.
- `tests/ways.test.ts` compares the ways with a slow and simple shortest path on random maps.
- **No side of the board may have an advantage.** Where a soldier stands must never decide whose turn it is. So do not go through soldiers in the order in which `SpatialHash` lists them (from the top left to the bottom right), and do not sort by x. Go by id, by distance, or along the way the group walks. Until 2026-12-25 three such places together made the army from the left win 57% of even fights: who is pushed first, how a group opens up, and which of several soldiers in the way counts. `tests/fair.test.ts` plays the same battle four times, turned by a quarter each time, and every soldier has to end up in the same place.
- Do not turn the order in `resolveCollisions` around every tick. It is just as fair, but the soldiers of a crowd that stands then jiggle by 1.17 instead of 0.73 units per second (`siege`).
- `Crowd` only sees who stands, not who walks. Those who walk are handled by `resolveCollisions`, which runs after everybody has moved.
- What the largest fight costs, and what was tried to make it cheaper, is in [performance.md](../visuals/performance.md#2-frame-budget). Measure a bundle, as the browser gets it: `tsx` alone makes small functions look much slower than they are. Only who stands is looked up, so an army on the march costs nothing extra.
- **A search for a place has to end.** In a pocket between a few soldiers who stand very close together, the outline of the row can lead around in circles, because some of them have already moved in this tick and others have not. So a search stops where it has been before. Until this was found (2026-12-25), one search in a fight of 800 took up to 900 steps and 40 ms, which is a visible hitch. A test in `tests/movement.test.ts` counts the steps.
- **The front row must not know who comes first.** Several soldiers often want the same gap. Who gets it is decided by who is closer, never by who is asked first. And an exact tie between two ways is decided by rounding, which is different on every side of the board, so the outline is followed at exactly the touching distance, and places that others take are part of it. `tests/fair.test.ts` finds such ties.
- A soldier who waits (`FrontRow.waits`) stands still on purpose. Whatever looks for idle or stuck soldiers has to know that.

## How to measure it

`npm run movement` puts big armies into fixed situations and prints one line for each. It takes about four seconds. Run it before and after a change, and put both tables in your pull request.

A crowd is chaotic: if everybody starts half a step to the side, the last soldier arrives a second or two sooner or later. So compare averages: `npm run movement -- --repeat 8` does everything eight times, each time with slightly different starts, in about 25 seconds.

To see it in the real game, `FRAMES=300 node tools/arena-shot.cjs <url> out send around swap friends meet attack site` films seven situations frame by frame.

| Column | Meaning | Good |
| --- | --- | --- |
| straight | How long an undisturbed walk takes | |
| half, all | When half of the army, and everybody, has stopped | Close to `straight` |
| off | Distance of the middle of the army from the click | Under 1, for soldiers who come one by one under 3. `corner` is sent into a wall, `siege`, `clash` and `battle` end in a fight |
| detour | How much farther they walked than needed | A few percent |
| stuck, worst | Seconds spent walking without getting anywhere, on average and for the unluckiest soldier | 0 |
| turns | How often a soldier turns back by more than a right angle within a quarter of a second, for every ten seconds that it walks | Up to 0.5, in `battle` up to 0.7 |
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
| Attack on a bunker (before [the front row](#the-front-row)) | | After 20 s 128 of 150 shoot, before 97 |

Before and after straight ways around buildings (2026-12-25):

| Situation | Before | After |
| --- | --- | --- |
| 80 Brutes around a long row of bunkers with gaps too narrow for them | 8 never arrive, each soldier is stuck for 5.2 s on average | All have arrived after 27 s, stuck for 0.5 s |
| Army past one bunker | Walks 2.1% farther than needed, nobody waits | 1.3%, but one soldier of 100 waits at the wall for 2 s |
| Soldiers sent after an enemy who stands behind a bunker | Push against the bunker's wall | Walk around it |

Before and after soldiers learned to get past each other (2026-12-25):

| Situation | Before | After |
| --- | --- | --- |
| Two soldiers walk straight at each other | Never get past | Pass without losing time |
| Two squads of 20 swap sides through the smallest gap (`swap`) | 26 of 40 never arrive | All after 14.2 s (7.2 s without anybody in the way) |
| Into a bunker that 150 friends stand around (`enter`) | 9.6 s | 5.9 s (5.5) |
| 80 soldiers through 80 idle friends (`friends`) | All after 19.1 s, one is stuck for 4.3 s | 13.8 s, nobody is stuck |
| Past one bunker (`bunker`) | All after 14.9 s, one is stuck for 2 s | 12.7 s, nobody is stuck |
| Rally point (`rally`) | A soldier is stuck for up to 4.4 s | 0.1 s |
| 80 Brutes around the end of a row (`around`) | The last one arrives after 26.8 s, 5.2 s of it stuck | 27.2 s and 4.6 s: no better |
| An army walks over an idle friend | Carries it along for 6.7 units | It moves by 0.7 |

Before and after soldiers squeeze through as soon as they are held up, not only when they are stuck (2026-12-25). When the last one arrives, average of eight repeats:

| Situation | Before | After |
| --- | --- | --- |
| 80 Brutes around the end of a row (`around`) | 27.7 s, the unluckiest is stuck for 2.4 s | 21.9 s, 0.9 s |
| Two squads swap sides through the smallest gap (`swap`) | 13.4 s | 9.0 s |
| 40 Brutes past two bunkers with a gap too narrow for them (`gap`) | 14.0 s | 11.7 s |
| 80 soldiers through 80 idle friends (`friends`) | 14.8 s | 13.4 s |
| 60 Brutes, Troopers and Snipers through 80 idle friends (a test) | 17.7 s | 13.6 s |
| Attack on a bunker (`siege`), before [the front row](#the-front-row) | 135 of 150 shoot after 24 s | 135 |

At 80% instead of 70% they would be a little faster still, but in a crowd they would walk inside one another more than twice as long.

## Known weak spots

- In big fights 2 to 5% of the soldiers get shut in between friends who shoot farther than they do, and stand there for a second or two until somebody falls. As far as we know that happens in StarCraft II as well.
- An attack closes its ring on the far side of a bunker, so whoever finds no room waits there. When somebody falls on the near side, it takes up to 9 seconds until the next one has walked around.
- An enemy who stands on a building site walks off it like a friend. In StarCraft II, as far as we know, an enemy in the way keeps a building from being placed.
- Brutes are squeezed together where a big group of them turns around the end of a row, and the last one takes almost twice as long as a single Brute would. Giving everybody a lane of their own around the corner was tried and did not arrive any sooner.
- The last soldiers of a long queue walk through the finished group if their place is on its far side.
- An army that is told to walk, not attack, through a closed line of enemies queues up along it. They find the ends of the line, but slowly: 8 of 30 were around it after 20 seconds.
- Nobody has compared this side by side with StarCraft II running. The descriptions above are from forum posts, not from measurements.
