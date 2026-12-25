# Balance testing with the headless runner

> **Updated 2026-12-24.** Run `npm run headless -- --games 1 --seed 3 --difficulty normal --max 90 --verbose`. Several seeds can run in parallel. Add `--mode teams` for 2v2v2v2; the default is free for all. On Normal, seeds 1 to 24, teams matches run 19 to 41 game minutes, 24 on average (28 before soldiers chose targets like the original's, 2026-12-25); free for all ran 17 to 31 the day before. Corners are random unless you pass `--fixed`. `npx tsx tools/ai-levels.ts` compares the difficulty levels. The old `--siege` option is gone, because Howitzers always deploy now. The runner prints **game** minutes, and a match is played 1.4 times faster, so 25 game minutes are about 18 real ones. The numbers now copy the original game, so the targets below describe matches; they are not a reason to change a number without asking Noah.

**[Spec]** The simulation is separate from rendering and input so AI-vs-AI matches run headless. A headless match should last 15 to 25 simulated minutes.

This doc is the method for using that runner to make balance decisions with evidence. Tags are explained in [../DESIGN.md](../DESIGN.md). Command names below are placeholders; use whatever the runner script in `package.json` is called and update this doc when it exists.

## Two kinds of tests

### 1. Duels (fast, run on every combat change)

`npx tsx tools/duel.ts` puts small armies into an empty arena without computer players and prints four tables in about 25 seconds. `--only matchups --size 40 --seeds 40` picks one table, the number of soldiers per side and the number of fights. Every seed is fought from both ends of the field, with its own small differences in how the soldiers stand. Other setups (upgrades, elite soldiers, Howitzers) go through `duel()` in the same file.

| Table | What it shows | Healthy |
| --- | --- | --- |
| Even fights | Same type, same number, both attack-move | The left side wins about half: 34% to 66% over 40 fights is noise, 45% to 55% over 400. Only Brutes waste shots. "Enemy in range, not shooting" stays near 0%. |
| Waiting against coming | Soldiers on Hold or idle against the same number that attack-moves | Idle soldiers and attackers win about equally often. Soldiers on Hold shoot back from the first second, but lose in the open: nobody behind the front row may step forward. |
| Type against type | How often each type beats each other one, and its health left | The type from the ring closer to the center wins with 40% to 75% left |
| One soldier in others | How many soldiers of another kind one is worth: what the interface says, and what is even in fights | Less than 10% apart, Snipers against Brutes 20% |

**[Measured]** 2026-12-25, 20 against 20, 40 fights each: Raiders beat Troopers with 46% of their health left, Brutes beat Troopers with 53% and Raiders with 71%, Snipers beat Troopers with 71%, Raiders with 71% and Brutes with 54%. The winner won every time.

Fights must not all begin on the same tick: units walk in an order that turns around every tick, and whoever sees the other a tick earlier shoots first and wins 60% to 70% of even fights. `duel()` waits a random moment, so this evens out.

#### What the interface says about strength

The console and the hover box say "10 of them fight like 13 of your Troopers" (`src/ui/strength.ts`). Two armies are even when each side has as much damage per second times health as the other, both added up over all its soldiers. That is Lanchester's square law, which fits because nearly everybody shoots at the same time. So one Brute is worth `sqrt((damage per second of a Brute on a Trooper x its health) / (damage per second of a Trooper on a Brute x its health))` Troopers. Extra damage, armor and the upgrades of both sides are in there. Range and speed are not.

**[Measured]** 2026-12-25, 20 to 30 a side: less than 10% off for every pair of types, elite soldiers and five levels of each upgrade, with one exception. A Sniper is worth 1.3 Brutes in fights, and it says 1.1. `npx tsx tools/duel.ts --only strength` measures it again, and `tests/strength.test.ts` checks three pairs against real fights.

### 2. Full matches (slower, run on any economy, AI, or pacing change)

Four AIs of the same difficulty, full game, recorded to JSON.

## Metrics to record per match

**[Judgment]**

- Match length, time of each elimination, winner seat.
- Per player per minute: minerals earned (split into kills, crystals, other), minerals spent (split into bunkers, upgrades, structures, nuke), supply used, bunkers owned per ring.
- Kills by killer unit type and victim unit type. Nuke kills separately.
- Upgrade levels bought per unit type, research bought and when.
- Time at supply cap per player.
- Number of AI retreats and re-engages (oscillation check).

## Targets

| Metric | Target | Source |
| --- | --- | --- |
| Median match length | 15 to 25 min, ideally near 20 | [Spec] |
| 10th / 90th percentile length | above 12 min / below 30 min | [Judgment] |
| Timeouts at 35 min | under 2% | [Judgment] |
| First elimination | 8 to 14 min median | [Judgment] |
| Win rate per seat (symmetric map) | 25% each, within the noise band below | [Judgment] |
| Crystal share of income | 20% to 35% | [Judgment] |
| Nuke share of all kills | under 15% | [Judgment] |
| Howitzer share of all kills | under 20% | [Judgment, see D11] |
| Each infantry type's share of kills | none under 10% once it is available | [Judgment] |
| Fraction of time at supply cap | 20% to 50% mid-game | [Judgment] |
| Retreats that flip back within 5 s | near zero | [Judgment] |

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
