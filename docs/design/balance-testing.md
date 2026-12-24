# Balance testing with the headless runner

> **Updated 2026-12-24.** Run `npm run headless -- --games 1 --seed 3 --difficulty normal --max 90 --verbose`. Several seeds can run in parallel. Add `--mode teams` for 2v2v2v2; the default is free for all. On Normal, seeds 1 to 3, teams matches ran 19 to 33 game minutes since soldiers join fights next to them and partners attack together (41 to 53 before); free for all runs 17 to 31. Corners are random unless you pass `--fixed`. `npx tsx tools/ai-levels.ts` compares the difficulty levels. The old `--siege` option is gone, because Howitzers always deploy now. The runner prints **game** minutes, and a match is played 1.4 times faster, so 25 game minutes are about 18 real ones. The numbers now copy the original game, so the targets below describe matches; they are not a reason to change a number without asking Noah.

**[Spec]** The simulation is separate from rendering and input so AI-vs-AI matches run headless. A headless match should last 15 to 25 simulated minutes.

This doc is the method for using that runner to make balance decisions with evidence. Tags are explained in [../DESIGN.md](../DESIGN.md). Command names below are placeholders; use whatever the runner script in `package.json` is called and update this doc when it exists.

## Two kinds of tests

### 1. Duel harness (fast, run on every combat change)

**[Judgment]** Spawn two groups in an empty arena, equal supply, attack-move into each other, no AI decisions. Record winner, survivors, and time.

Standard duel set (20 supply each side, at upgrade level 0 and at level 5):

| Duel | Expected |
| --- | --- |
| Same type vs same type | 50% win rate over seeds; checks for side bias |
| Raider vs Trooper | Raider wins with 40% to 70% left |
| Brute vs Raider | Brute wins with 40% to 70% left |
| Sniper vs Brute | Sniper wins with 40% to 70% left |
| Trooper vs Sniper | Trooper wins if D7 is adopted, else record |
| Howitzer (3) + Troopers vs Troopers, clumped | Howitzer side wins |
| Howitzer (3) + Troopers vs Troopers, spread | Close fight |
| Weapons +3 vs armor +3 (same type) | Close to 50%, since they should be equal value |

Run each duel over 20 seeds with small random jitter in start positions. A duel takes seconds, so this can run in CI.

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
