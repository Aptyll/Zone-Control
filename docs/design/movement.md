# How armies move

> For anyone who touches `src/sim/formation.ts` (places), `src/sim/ways.ts` (ways around buildings), `src/sim/crowd.ts` (getting past each other) or the walking code in `src/sim/world.ts`. Numbers live in `GROUP` and `CROWD` in `src/config.ts`. Tags are explained in [../DESIGN.md](../DESIGN.md).

## What we copy

The original has no movement rules of its own: its units walk the way every StarCraft II unit does. The map file holds only their speeds and sizes. So this page follows what players and developers have written about StarCraft II, and everything it cannot answer is judged by eye.

- **[Researched]** A group walks in a straight line along the shortest way on the ground, and arrives clumped up. The farther away the click, the later it closes up ([TL: concaves](https://tl.net/forum/sc2-strategy/245596-micro-tactic-concave-blinking?page=5), [TL: positioning](https://tl.net/forum/sc2-strategy/187892-positioning-formations-and-tactics), [Blizzard forum](https://us.forums.blizzard.com/en/sc2/t/new-move-command-reposition/16303)).
- **[Researched]** Moving units push friends who stand around idle out of the way, but not friends on Hold Position ([TL: dynamic unit movement](https://tl.net/forum/starcraft-2/223889-dynamic-unit-movements-your-thoughts)). Which unit can push which is a number in the unit's data ([SC2Mapster: Push Priority](https://sc2mapster.wiki.gg/wiki/Data/Units)).
- **[Researched]** Units steer around each other, and in the worst case they stop minding each other's size and pass right through ([TL: the mechanics of SC2](https://tl.net/forum/starcraft-2/132171-the-mechanics-of-sc2-part-1?view=all)).
- **[Researched]** It finds ways on a mesh of the open ground, not on a grid, so units walk in any direction and turn at corners. The posts refer to a talk by one of its programmers ([GameDev.net](https://www.gamedev.net/topic/624135-does-starcraft2-use-navmesh-a-or-grid-a-for-pathfinding/), [Sonar Avoidance](https://lukaschod.github.io/project-dawn-website/blog/sonar-avoidance)); we have not seen the talk itself.
- **[Researched]** In a fight, whoever has an enemy in range stops and stands firm. Those behind cannot push. They wait or walk around to the sides, so the front gets wider and wider ([TL: modeling an engagement](https://tl.net/blogs/347687-starcraft-math-modeling-an-engagement), [TL: stutter step](https://tl.net/forum/sc2-strategy/249141-what-is-the-importance-of-stutter-step), [Blizzard: unit positioning](https://news.blizzard.com/en-us/article/6640646/game-guide-unit-positioning)). **Here it is different**, see [the front row](#the-front-row).
- **[Judgment]** How dense the crowd is, how soon a soldier gives up, how wide a turn it makes, and everything else in `GROUP` and `CROWD`.

## How it works

1. **Everybody gets a place of their own.** An order for a group goes through `gather`. The group becomes a ball around the click: whoever is in front stays in front, whoever is on the left stays on the left, and everybody stands as far from the middle as the soldiers inside need. An army that already stands in a ball moves over as it is, so even a tiny step moves everyone.
2. **One soldier stands exactly on the click.** So a group sent onto a crystal always picks it up.
3. **Next to a wall the ball moves over** until most of it stands in the open. Whoever would still stand in a wall gets the closest free place. From the middle of the group, every place is in a straight line.
4. **The way there is the shortest one: straight lines from corner to corner.** Four times a second a soldier looks for the farthest point it can walk straight to: its own place, the middle of the group, or the next corner. So it stops hugging a wall as soon as the ground ahead is open. If somebody stands at a corner, it goes around them.
5. **It only goes where it fits.** Every size of unit has its own map of walls. Infantry walks through the smallest gap between two buildings (2 units), a Brute needs 2.5 and a Howitzer 3. If there is no way at all, it walks up to the wall and stops.
6. **A place that is taken is given up.** Soldiers from a rally point arrive one by one and all want the same spot. From 25 units away a soldier sees whether somebody stands on its place, and takes a free one: close to the middle of the group, but rather on its own side than behind everybody else. That is how the crowd at a rally point stays a ball. If it is already as close to the middle as its place was, it stops right there.
7. **Nobody pushes forever.** A soldier that has hardly moved for half a second, with others standing all the way to where it is going, stops there.
8. **Attacking a building is different.** Its attackers get no places and never give up. They keep coming until the building is in range, so they end up all around it.
9. **Whoever stands where a building goes up walks off the site** at its own speed (`GROUP.leaveSite`). Before, it jumped up to 4.7 units in one tick. After two seconds nobody is left on it, not even in a crowd of 150, and from then on the building is a wall like any other.

### Getting past each other

Whoever walks looks 3 units ahead for anybody who stands there (`Crowd.way`):

1. **A small turn first.** If a turn of up to 60 degrees leads past them, it goes around. It stays on the side it picked, so it does not dither.
2. **Friends step aside.** If a small turn is not enough, it walks straight on, and idle friends make room. The walker is slowed down by this, so an army no longer carries an idle friend along. Friends who shoot give way much less.
3. **Some stand firm:** whoever is on Hold Position, a Builder at work, a dug-in Howitzer, and every enemy who stands. Nobody moves them. A walker goes around them, back the way it came if it has to.
4. **Two who walk into each other both step to their right.** Before, two soldiers who came straight at each other pushed until one got a new order.
5. **Whoever is held up squeezes through.** A soldier that made less than 70% of its way in half a second walks right through its friends for a second, and until it is past them. That is what gets two squads through a gap that is one soldier wide, and a big Brute out of a crowd. It does not work on enemies, for soldiers who are after an enemy, and for an attack that would push into friends who already shoot, so nobody piles up behind a front. Friends who go the same way are left alone too, unless they are squeezing through as well. (Without that exception, two of them can push each other back and forth in front of a gap forever.)

### The front row

In StarCraft II whoever shoots stands firm. Here the second row presses on from behind until it is in range too, and that pushes the first row forward by about half a unit per second in a big fight. It has been like this since before anybody thought about it. Both ways were built and measured (2026-12-25, averages of six fights with slightly different starts):

| | Here | Like StarCraft II: whoever shoots stands firm, the others go to the closest room beside them |
| --- | --- | --- |
| 40 against 40, mixed | 20 s, a soldier shoots 70% of the time | 26 s, 43% |
| 60 against 60 Troopers | 19 s, 64% | 28 s, 38% |
| 100 against 100, mixed | 26 s, 61% | 43 s, 30% |
| 40 at a lone bunker | It falls after 35 s | 39 s |
| 40 at the first of three bunkers in a row | 35 s | 72 s |
| 40 at a bunker behind two turrets | 91 s, 17 come out alive | It still stands after 150 s, 6 are alive |

Which unit type beats which is the same both ways (`tools/duel.ts --only matchups`, 20 and 60 a side), and a bigger army wins by nearly as much. Here two armies meet as compact walls; the other way they stretch into long thin lines, and an attack becomes a ring around the bunker. How StarCraft II does it comes from guides and forum posts, not from measuring it. Which way Centerfall should go is D36 in [DESIGN.md](../DESIGN.md#open-decisions-for-noah).

**Tried and left out:** only when they attack a building, soldiers behind the front row go to the closest room beside it, if that is no more than 5 units farther. Around a lone bunker this makes a crescent instead of a crowd, the bunker falls just as fast (35.6 instead of 35.3 s with 40 soldiers) and the front row is pushed half as much. But with two turrets in front of the bunker only 13.5 instead of 17 of the 40 come out alive, and in a row of three bunkers the first one takes 40 instead of 35 s, because those at the ends shoot at its neighbors. Close together is simply the better way to attack here.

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
- A tick with 800 soldiers in a fight costs about 3.3 ms, of which looking ahead and squeezing through are about 0.2 ms. Only who stands is looked up, so an army on the march costs nothing extra.

## How to measure it

`npm run movement` puts big armies into fixed situations and prints one line for each. It takes about three seconds. Run it before and after a change, and put both tables in your pull request.

A crowd is chaotic: if everybody starts half a step to the side, the last soldier arrives a second or two sooner or later. So compare averages: `npm run movement -- --repeat 8` does everything eight times, each time with slightly different starts, in about 20 seconds.

To see it in the real game, `FRAMES=300 node tools/arena-shot.cjs <url> out send around swap friends meet attack site` films seven situations frame by frame.

| Column | Meaning | Good |
| --- | --- | --- |
| straight | How long an undisturbed walk takes | |
| half, all | When half of the army, and everybody, has stopped | Close to `straight` |
| off | Distance of the middle of the army from the click | Under 1, for soldiers who come one by one under 3. `corner` is sent into a wall, `siege` and `clash` end in a fight |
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
| Attack on a bunker (`siege`) | 135 of 150 shoot after 24 s | 135 |

At 80% instead of 70% they would be a little faster still, but in a crowd they would walk inside one another more than twice as long.

## Known weak spots

- In a big attack the second row pushes the first one forward (see [the front row](#the-front-row)).
- An enemy who stands on a building site walks off it like a friend. In StarCraft II, as far as we know, an enemy in the way keeps a building from being placed.
- Brutes are squeezed together where a big group of them turns around the end of a row, and the last one takes almost twice as long as a single Brute would. Giving everybody a lane of their own around the corner was tried and did not arrive any sooner.
- The last soldiers of a long queue walk through the finished group if their place is on its far side.
- An army that is told to walk, not attack, through a closed line of enemies queues up along it. They find the ends of the line, but slowly: 8 of 30 were around it after 20 seconds.
- Nobody has compared this side by side with StarCraft II running. The descriptions above are from forum posts, not from measurements.
