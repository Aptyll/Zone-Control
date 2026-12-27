# Balance testing with the headless runner

> **Updated 2026-12-25.** The tools, all with `npx tsx`:
>
> | Question | Tool |
> | --- | --- |
> | Who wins, and after how long? | `tools/headless.ts --games 1 --seed 3 --mode teams --difficulty normal --max 90 --verbose` (also `npm run headless --`) |
> | How does a match unfold: army size, income, purchases, minute by minute? | `tools/pace.ts`, see [Match pace](#3-match-pace) |
> | Does a change make the computer players better? | `tools/ai-against.ts`, new against old in the same match |
> | Are the difficulty levels still apart? | `tools/ai-levels.ts` |
> | What is a first match like, and is the computer partner there when it counts? | `tools/beginner.ts`, a scripted beginner. With `--asks defend` it calls the partner to bunkers under attack |
> | Does the partner defend well where it was asked to? | `tools/guard.ts`, staged fights around that place |
> | Who wins a small fight? | `tools/duel.ts` |
>
> `--set BLOCK.key=value` changes a number for one run in the first three and in `tools/beginner.ts`. Corners are random unless you pass `--fixed`. All of them print **game** minutes, and a match is played 1.4 times faster, so 40 game minutes are about 29 real ones.
>
> The numbers copy the original game, so the targets below describe matches; they are not a reason to change a number without asking Noah.

**[Spec]** The simulation is separate from rendering and input so AI-vs-AI matches run headless. The November spec asked for 15 to 25 simulated minutes. Since "as similar to the original as possible" (Noah, 2026-12-24) the yardstick is the original, whose two fully recorded matches ran 43 and 49 game minutes.

This doc is the method for using that runner to make balance decisions with evidence. Tags are explained in [../DESIGN.md](../DESIGN.md). Command names below are placeholders; use whatever the runner script in `package.json` is called and update this doc when it exists.

## Two kinds of tests

### 1. Duels (fast, run on every combat change)

`npx tsx tools/duel.ts` puts small armies into an empty arena without computer players and prints four tables in about 25 seconds. `--only matchups --size 40 --seeds 40` picks one table, the number of soldiers per side and the number of fights. Every seed is fought from both ends of the field, with its own small differences in how the soldiers stand. Other setups (upgrades, elite soldiers, Howitzers) go through `duel()` in the same file.

| Table | What it shows | Healthy |
| --- | --- | --- |
| Even fights | Same type, same number, both attack-move | The left side wins about half: 34% to 66% over 40 fights is noise, 45% to 55% over 400. Only Brutes waste shots. "Enemy in range, not shooting" stays near 0%. |
| Waiting against coming | Soldiers on Hold or idle against the same number that attack-moves, idle ones also with three times as many | Idle soldiers win about as often as attackers, and a little more often in big armies. If a big army loses almost every time, its last rows do not join in. Soldiers on Hold shoot back from the first second, but lose in the open: nobody behind the front row may step forward. |
| Type against type | How often each type beats each other one, and its health left | The type from the ring closer to the center wins with 40% to 75% left |
| One soldier in others | How many soldiers of another kind one is worth: what the interface says, and what is even in fights | Less than 10% apart, Snipers against Brutes 20% |

**[Measured]** 2026-12-25, 20 against 20, 40 fights each: Raiders beat Troopers with 46% of their health left, Brutes beat Troopers with 53% and Raiders with 71%, Snipers beat Troopers with 71%, Raiders with 71% and Brutes with 54%. The winner won every time.

Fights must not all begin on the same tick: units walk in an order that turns around every tick, and whoever sees the other a tick earlier shoots first and wins 60% to 70% of even fights. `duel()` waits a random moment, so this evens out.

**[Measured]** 2026-12-25, no side of the board has an advantage: 40 to 60 soldiers a side, all of one type, the army from the left wins 50.4% and the one from the top 50.3% of 5,745 even fights (before 56.8% and 46.1% of 2,869). Swapping the two player numbers changes nothing at all. `tests/fair.test.ts` watches over it, and [movement.md](movement.md#keep-in-mind-when-you-change-this) says how to keep it that way.

#### An army that stands around

Most armies of a new player stand around when they are attacked, so this has to work without a click.

**[Measured]** 2026-12-25, a ball of idle soldiers against as many who attack-move in a ball:

| Army on each side | Before: idle wins, attackers left | Now |
| --- | --- | --- |
| 40 Troopers | 10%, 7 left | 52%, 3 left |
| 100 Troopers | 0%, 47 left | 47%, 5 left |
| 40 Brutes | 0%, 14 left | 45%, 3 left |
| 100 of all four types | 0%, 49 left | 96%, none left |
| 160 of all four types | 0%, 94 left | 4%, 21 left |

Before, a soldier only joined when somebody within 12.5 units was already shooting. A ball of 100 is 25 units deep, so about 40 of them watched until the fight came to them. Now the word goes from soldier to soldier (`Targeting.help`). In a ball of 160 the last ones still stay, because their post is farther from the enemy than they may chase (`COMBAT.idleLeash`).

An army must not run after everybody, though. Of 100 idle soldiers, this many leave their spot:

| What happens | Before | Now |
| --- | --- | --- |
| One Trooper attacks | 44 | 2 |
| One Raider walks past | 39 | 2 |
| One Sniper shoots and runs | 5 | 5 |
| Six Raiders shoot and run | 42 | 20 |
| Twenty Troopers attack | 63 | 67 |

Nor after the shells of its own Howitzer. Of 20 idle soldiers around one that shells enemies 26 units away, none leaves it. (For half a day all 20 did, because the gun counted as a friend in a fight.) In 24 whole matches with this fix and 24 without it, computer players took 43 and 41 game minutes on average, which is within chance (plus or minus 2.4).

A Howitzer is as tough as a building, so everybody goes for it. 60 idle Troopers kill a deployed one 12 units away within 20 seconds. For half a day it counted like one soldier: then only 12 of them shot at it, and it had 81% of its health left after 30 seconds.

Whole matches stay about as long: 19 matches of computer players took 44 game minutes (median, 32 to 75), 18 matches before took 41 (26 to 59). On Easy a scripted beginner still wins every match, about 3 game minutes later (20 instead of 17, 12 matches each), because armies that stand around at an enemy's base now fight back too.

**Next to their own bunker:** 30 idle Troopers stand 9 units from the middle of a bunker, and 20 enemies shoot it from the far side. Before, all 30 watched, and after a minute the bunker was down to 21%. Now they go after 0.1 seconds, the bunker keeps 95%, and all 20 enemies fall. From 27 units away nobody goes, before and now. 13 whole matches of computer players took 46.5 game minutes on average (46.6 in 19 matches before), and the scripted beginner on Easy won 12 of 12 after 20.7 minutes (12 of 12 after 20.3).

#### What the interface says about strength

The console and the hover box say "10 of them fight like 14 of your Troopers" (`src/ui/strength.ts`). A soldier's strength against another is its damage per second on it, times its own health, next to the same for the other. Extra damage, armor and the upgrades of both sides are in there. Range and speed are not.

How many others is one worth that is twice as strong? If everybody can always shoot, 1.4 (the square root: Lanchester's square law). If there is only room for a few at a time, 2 (his linear law). Since [the front row stands firm](movement.md#the-front-row) fights are in between, and `STRENGTH.power` is 0.65 instead of 0.5.

**[Measured]** 2026-12-25, every pair of types and every elite soldier, 10, 20, 30 and 40 a side, 24 fights for each step: of the ten pairs, one or two are more than 10% off. A Raider is worth 1.3 to 1.4 Troopers, and it says 1.2. A Sniper is worth 1.2 to 1.3 Brutes, and it says 1.1. With 0.5 it was too low by 9% on average, and four or five pairs were more than 10% off. `npx tsx tools/duel.ts --only strength` measures it again, and `tests/strength.test.ts` checks three pairs against real fights.

#### What decides a real fight

**[Measured]** 2026-12-25, 275 fights of computer players and 109 of a scripted beginner in team matches, each seen from one side: **how many times more soldiers one side loses is how many times more enemies were shooting at the same time, times how much stronger each of them was in damage and health** (`src/ui/strength.ts`). That names the loser in 93% and 95% of them. It still does since the front row stands firm (last column: two matches of computer players, 673 times that somebody clearly won or lost).

| What you look at | Names the loser, computer players | Beginner | With the front row |
| --- | --- | --- | --- |
| Soldiers shooting at the same time and how strong they are | 93% | 95% | 93% |
| Only how many shoot at the same time | 81% | 83% | 88% |
| Only how strong they are | 64% | 77% | 73% |
| How many were there at the same time, also those who wait | | | 57% |
| How many took part in total | 46% | 58% | |

The last line is a coin flip because the losing side keeps sending soldiers after those who died. The sentence after a lost fight counts the first line ([onboarding.md](onboarding.md#in-match-help)). Two things to know when you use it:

- Even armies differ by 1.2 on average in who shoots, and by up to 1.3, by chance. `COACH.clear` is 1.25: the sentence comes only after a costly loss, and there it is right more often than with a higher number, which would leave a third of the losses without a reason.
- The better side also keeps more of its soldiers shooting, because fewer of them die. From equal armies, soldiers that are worth twice as many end up with nearly twice as many shooting (2 to the power of `COACH.snowball`). Take that part out before you blame the numbers. Snipers get even more, thanks to their range.

**Why no line says who is winning right now.** It was tried with this formula. In the arena of `tools/duel.ts` it is right 92% to 98% of the time. In 1,209 fights from real matches it was right about the next three seconds in 56% to 63%, and about the rest of the fight in half of them, because soldiers keep arriving. A display that is wrong half of the time is worse than none. The interface says what is certain instead: how strong one soldier is, and after a fight why it was lost. All of this comes from computer players and scripts, not from people.

### 2. Full matches (slower, run on any economy, AI, or pacing change)

Computer players of the same difficulty, full game.

### 3. Match pace

`tools/pace.ts` records matches minute by minute and prints two sets of them next to what we know of real matches:

```
npx tsx tools/pace.ts --seed 1 --games 2 > /tmp/now-1.jsonl
npx tsx tools/pace.ts --report /tmp/before-*.jsonl -- /tmp/now-*.jsonl
```

**[Measured]** 2026-12-25, all-computer 2v2v2v2 on Normal, medians in game minutes. No number of the original changed in between. "Careless" is main at 3766008, 8 matches. "Careful" is main at 61ea8e4, where a computer player keeps its army together and the front row stands firm. "Planned" is the same with [planned attacks](ai.md#a-push), and "Now" also [fills attacked bunkers](ai.md#what-an-early-knockout-costs-and-what-wins-it-back) once a team is out. 24 matches each for those three, on the same seeds, up to 70 minutes.

| | Careless | Careful | Planned | Now | Real matches of the original |
| --- | --- | --- | --- | --- | --- |
| Match length | 24 (20 to 26) | 47 (27 to over 70) | 35 (25 to 54) | 38 (26 to over 70) | 43 and 49, usually 35 to 56 |
| ... on average | 24 | over 48 | 36 | 41 | 46 |
| Undecided after 70:00 | none | 2 of 24 | none | 1 of 24, it ended at 71 | long ones take over an hour |
| First team out | not counted | 44 (25 to over 70) | 27 (12 to 33) | 27 (12 to 33) | somewhere between 7 and 28 |
| Matches with a team out by 28:00 | not counted | 2 of 24 | 15 of 24 | 15 of 24 | not known |
| The best team's part of all income just before that | not counted | 65% | 40% | 40% | not known, 25% is even |
| Second team out | not counted | 46 | 34 | 36 | not known |
| Second bunker | 6.6 | 6.8 | 6.8 | 6.8 | 7 to 8 |
| Third bunker | 10.7 | 10.9 | 10.8 | 10.8 | 13 to 14 |
| First Howitzer of the match | 19 | 16 | 17 | 17 | 14 to 17 |
| Howitzers built per player | 0.2 | 1.7 | 0.7 | 1.0 | not known |
| Soldiers of a player at 5:00 | 28 | 39 | 39 | 39 | 37 to 42 |
| ... at 10:00 | 27 | 38 | 37 | 37 | 37 to 42 |
| ... at 20:00 | 27 | 43 | 41 | 43 | 60 |
| Supply limit filled at 10:00 | 51% | 68% | 67% | 67% | 88% |
| Whole armies lost, per player and 10 minutes | 1.6 | 0.6 | 0.7 | 0.6 | not known |
| Nukes per match | 8 | 15 | 11 | 11 | not known |

The last column comes from two full recordings and a few partial ones, and the usual length and the first team out from what the casters say about their matches.

Still off: 27 is at the late end of what the casters describe, armies of computers hardly grow after 10:00, and half of the matches end before 38:00. Why nobody used to fall, what an early knockout costs and what wins it back is in [ai.md](ai.md#why-nobody-fell-before-the-end). A match with people in it is less even than one between computers of one level.

**A person's army does grow** as in the recordings. The scripted beginner who follows the tips has 39 soldiers at 10:00 and 69 at 20:00 beside [today's partner](ai.md#a-persons-partner), against 37 to 42 and 60 (medians of 24 matches on Normal; 23 and 53 beside the partner of before). So the rules leave room for it. Computers stay at about 43 because they trade soldiers all the time: kills are about four fifths of their income. Holding back longer after a lost fight did not make them stronger ([tried and dropped](ai.md#tried-and-dropped)).

**Free for all** went the same way, 8 matches each on Normal: the first player is out after 19 game minutes instead of 41 (median), and matches end after 37 instead of 43 on average, with 23 to 58 in between. With planned attacks alone they ended after 30. No recording of the original in that mode is known.

**Eight Hard computers** fill their bunkers from the start and take longer: the first team is out at 31, and matches end after 46 on average (5 matches, 35 to 64). While soldiers stayed inside for good it was 33 and 46.

### 4. New computer players against the old ones

Every computer player gets better or worse together in a full match, so its length says nothing about who plays better. `tools/ai-against.ts` puts two pairs of each version into the same match:

```
git worktree add /tmp/old origin/main && ln -s $PWD/node_modules /tmp/old/node_modules
npx tsx tools/ai-against.ts --other /tmp/old --seed 1 --games 3 > /tmp/against-1.jsonl
npx tsx tools/ai-against.ts --report /tmp/against-*.jsonl
```

To judge one decision, play the first 16 minutes with it switched off or changed (`--set AI.normal.countLosses=false --max 16`) on 24 seeds, and compare the new side's share of all minerals earned. That settles within about 1.5 points, long before wins do.

## Metrics to record per match

**[Judgment]**

- Match length, time of each elimination, winner seat.
- Per player per minute: minerals earned (split into kills, crystals, other), minerals spent (split into bunkers, upgrades, structures, nuke), supply used, bunkers owned per ring.
- Kills by killer unit type and victim unit type. Nuke kills separately.
- Upgrade levels bought per unit type, research bought and when.
- Time at supply cap per player.
- Number of AI retreats and re-engages (oscillation check).

## Targets

**The pace of a match** is the last column of the table under [Match pace](#3-match-pace): what the recordings of the original show. Those are two full 2v2v2v2 matches of an older version and a few partial ones, played by experienced people, so treat them as a direction and not as a limit. The November spec aimed at 15 to 25 minutes with bunkers of a tenth of the health; that target is history.

**Health of a match**, whatever its length:

| Metric | Target | Source | Between Normal computers, 2026-12-25 |
| --- | --- | --- | --- |
| Win rate per seat (symmetric map) | the same for everybody, within the noise band below | [Judgment] | Not counted lately. Even fights are fair (`tests/fair.test.ts`) |
| Nobody goes out before the third bunker is possible | about 7 min | [Judgment, from the recordings] | First player at 10, first team at 12, the earliest of 24 matches |
| Matches that never end (teams, 90 min) | none | [Judgment] | None, the longest took 71 minutes |
| Each infantry type's share of kills | none under 10% once it is available | [Judgment] | See below. Raiders are at 9% around minute 25, and Snipers at 4 to 7% after 30:00, when few of them are left |
| Minutes in which a player buys nothing | under 10% | [Judgment] | 5%, and never more than 3 in a row |
| Retreats that flip back within 5 s | near zero | [Judgment] | Not counted lately |

**What does the killing**, in shares of all kills, with the share of all soldiers in brackets (4 matches; `tools/pace.ts` counts it for whole matches):

| Game minutes | Troopers | Raiders | Brutes | Snipers | Howitzers | Turrets | Nukes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 to 10 | 78% (92%) | 3% (3%) | 6% (5%) | 0% | 0% | 1% | 13% |
| 10 to 20 | 33% (48%) | 11% (17%) | 37% (29%) | 15% (6%) | 1% | 3% | 1% |
| 20 to 30 | 23% (40%) | 9% (19%) | 43% (33%) | 14% (8%) | 5% (1%) | 4% | 2% |
| 30 to 40 | 24% (36%) | 14% (25%) | 44% (34%) | 4% (4%) | 10% (1%) | 3% | 2% |
| from 40 on | 24% (38%) | 16% (26%) | 33% (27%) | 7% (7%) | 16% (2%) | 3% | 2% |

So every kind of soldier keeps a job to the end, the first nukes make the early big moments, and Howitzers grow into what the casters say about them: they decide the late game.

## Sample sizes

**[Judgment, standard binomial math]** With four seats, each seat should win 25%. The standard error of a win rate over n matches is `sqrt(0.25 x 0.75 / n)`:

| Matches | Standard error | 95% band around 25% |
| --- | --- | --- |
| 50 | 6.1% | 13% to 37% |
| 200 | 3.1% | 19% to 31% |
| 800 | 1.5% | 22% to 28% |

Use at least 200 matches before claiming a win-rate change. For match length, 50 matches is usually enough to see the median move. Fix seeds so before-and-after runs use the same set.

## Workflow for a balance change

1. Write down the hypothesis and the metric it should move ("Howitzer kills are 28%; cutting splash radius by 15% should bring them under 20% without moving match length by more than 1 minute").
2. Run the baseline on the current commit with a fixed seed set. Save the summary JSON under `balance-runs/` (gitignored), keep only the summary table in the PR.
3. Change one thing. Steps of 10% to 20% are usually big enough to see and small enough to not overshoot.
4. Run the same seeds again.
5. Put a before-and-after table in the PR, and update `balance.md` with the new value and a **[Measured]** tag, date, and commit.
6. If the AI changed in the same PR, say so. The AI is the only player in these tests, so AI and balance effects are tangled.

## Limits of this method

**[Judgment]** Be honest about these when reporting results.

- AI-vs-AI shows how the AI plays the numbers, not how a human does. A strategy the AI never uses will look weak in the data even if it is strong.
- Headless tests cannot measure fun, readability, or onboarding. Those need people (see onboarding.md).
- Frame rate cannot be measured headless. The 60 fps target needs a real browser on real hardware; cloud headless Chromium numbers are estimates.
