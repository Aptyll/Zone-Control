# Balance model and targets

> **Superseded for numbers, 2026-12-24.** Unit stats, prices, counters, supply, upgrades and the nuke now match the original game: see [original-reference.md](original-reference.md). The values and formulas below were written for the older spec. The general reasoning (square law, snowball, visible counters) still applies. Do not change a number to fit a target below without asking Noah.

This doc gives the math for reasoning about Zone Control's numbers, the targets those numbers should hit, and recommended starting values where the spec leaves gaps. Tags are explained in [../DESIGN.md](../DESIGN.md).

Nothing here is **[Measured]** yet. Every proposed value is a starting point for the headless runner to confirm or reject ([balance-testing.md](balance-testing.md)).

## 1. The core math: Lanchester's square law

**[Researched]** For aimed, ranged fire where each shooter hits one target at a time, fighting strength grows with the square of unit count but only linearly with per-unit quality (Lanchester's square law). Two armies A and B with per-unit firepower a and b: A wins if `a x A² > b x B²`. To make up for being outnumbered 2 to 1, you need 4x the per-unit quality.

What this means for Zone Control **[Judgment, derived from the source]**:

- **A unit's combat value is `L = sqrt(DPS x HP)`.** An army's strength is `(sum of L)²`. Doubling damage or doubling HP each multiply L by about 1.41, the same as adding 41% more units.
- **Weapons and armor upgrades should be valued equally.** Under the square law, +10% damage and +10% effective HP are worth exactly the same. That makes "keep levels even" a sound AI rule.
- **Ranged blobs snowball.** The bigger blob loses fewer units, so it wins by more than its numeric edge. A 1.5x damage counter, in an equal fight, leaves the winner with `sqrt(1 - 1/1.5) = 58%` of its army alive. That is a clear win, not a wipe, which is about right for a soft counter.
- **Splash breaks the square law.** **[Researched]** The law does not apply to area weapons. The Howitzer and the nuke punish clumped blobs, which is exactly the counter-pressure the genre needs. Test them separately, against clumped and spread targets.
- **Not every unit is in range at once.** **[Researched]** The law overstates whole-army fights because not all units engage. Chokepoints, range, and unit radius reduce the blob advantage. Soft separation (spec) is part of balance, not just looks.

## 2. Unit roles and recommended attack cooldowns

The spec gives damage but not attack speed. Proposed cooldowns **[Judgment]** are chosen so that per-supply value rises with each ring by roughly 25%, while per-production-second value stays roughly flat.

| Unit | Role (one line, for players) | Cooldown (s) | DPS | Time to kill same unit (s) | L = sqrt(DPS x HP) | L per supply | L per bunker second |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Trooper | Cheap swarm, fast to replace | 0.60 | 10.0 | 4.8 | 22.4 | 22.4 | 11.2 |
| Raider | Fast raider, hunts Troopers and crystals | 0.60 | 13.3 | 4.2 | 28.3 | 28.3 | 9.4 |
| Brute | Tank line, slows what it hits | 1.10 | 10.9 | 11.0 | 36.9 | 36.9 | 9.2 |
| Sniper | Long-range sniper, deletes Brutes | 1.30 | 19.2 | 3.9 | 43.9 | 43.9 | 8.8 |
| Howitzer | Slow splash artillery, breaks blobs | 2.00 | 20.0 single target | 8.0 | 63.2 | 21.1 | built, not spawned |

"Time to kill" counts whole shots (`(ceil(HP / damage) - 1) x cooldown`), since the first shot lands at time zero. Computed by script, not measured.

The key consequence of these numbers **[Judgment]**:

- **Outer rings win on flow, inner rings win on supply.** A Trooper bunker produces the most combat value per second. A Sniper bunker produces the most per supply slot. One bunker filling 55 supply with Troopers hits the cap in about 110 seconds, so supply becomes the limit early. From then on, inner rings are where power comes from. That is the spec's intent ("stronger units require map control") expressed in numbers.
- **Keep this shape when tuning.** Target per-supply value ratios of about 1.0 : 1.25 : 1.6 : 2.0 from outer to center. If the center becomes better on both flow and supply, every game collapses into a center fight in minute two.

Recommended unit collision radii **[Judgment]**: Trooper 0.5, Raider 0.5, Brute 0.75, Sniper 0.55, Howitzer 1.1. Bigger units read as tougher and spread out blobs a little.

**[Original ZC, high]** In casted pro games, tanks decide the late game: both studied games went to the side with more tanks and more range. Tanks there cost about 1,500 vs about 250 for a bunker [medium]. The spec's 200-mineral Howitzer is relatively much cheaper, so watch for Howitzer spam (D11, D22). Counterplay seen in the original: snipe tanks with fast units before they set up, nuke the push, catch them away from shield towers.

Howitzer splash **[Judgment]**: radius 2.0, full damage within 0.5, falling to 50% at the edge. Splash does not hit friendly units (spec: only the nuke has friendly fire).

Store damage as a float and never round it. Rounding creates breakpoints where one upgrade level suddenly saves a whole shot, which makes upgrades feel random.

## 3. Counters

**[Spec]** Sniper 1.5x vs Brute, Brute 1.5x vs Raider, Raider 1.5x vs Trooper.

Matchup times (one shooter vs one target, with multiplier, by script):

| Attacker vs target | Time to kill (s) | Reverse (s) |
| --- | --- | --- |
| Raider vs Trooper | 2.4 | 5.4 |
| Brute vs Raider | 3.3 | 9.0 |
| Sniper vs Brute | 3.9 | 8.8 |
| Trooper vs Sniper (no multiplier) | 9.6 | 1.3 |

The last row shows the gap behind open decision D7: nothing counters the Sniper. **[Judgment]** Recommendation: Trooper 1.5x vs Sniper, which closes the loop and gives outer-ring bunkers a late-game purpose.

Target for counters **[Judgment]**: in an equal-supply duel, the countering side should win with 40% to 70% of its units left. Below 40% the counter is meaningless. Above 70% the counter becomes a hard counter and fights get decided by army composition before anyone moves.

Make counters visible **[Researched, see visual-style.md]**: players cannot use a counter they cannot see. Show a small "effective" spark on counter hits, and show the counter chain as a loop of unit shapes on the start screen and in the ring legend.

## 4. Economy

**[Spec]** Income only from kills and crystals. No workers and no passive income.

### Bounty

**[Judgment]** Rule: **bounty = 1 mineral per second of bunker spawn time**. It is easy to explain and makes trades fair across rings.

| Kill | Bounty |
| --- | --- |
| Trooper | 2 [Spec] (one original-game video shows 5 [M], see D17) |
| Raider | 3 |
| Brute | 4 |
| Sniper | 5 |
| Howitzer | 20 (10% of its cost) |
| Builder | 35 [Original ZC] |
| Bunker | 150 (proposed, see D10) |

### Income estimate and pricing in "income minutes"

**[Judgment]** Two even one-bunker players trading Troopers each kill about 0.5 units per second, which is 1 mineral per second or 60 per minute. Crystals add lumps of 50 to 250. A rough early income is 60 to 150 minerals per minute per player, rising as armies and bunker counts grow.

Because income is uncertain until measured, price things in **income minutes** (cost divided by the median income per minute at that game time, from the headless runner), not in raw minerals. Targets:

| Purchase | Target cost in income minutes |
| --- | --- |
| First extra bunker | 2 to 3 (bought around minute 3 to 4) |
| Later bunkers | 2 to 4 at the time they are bought |
| One upgrade level | 0.3 to 1 |
| One-time research | 1 to 2 |
| Depot, sensor, shield tower | 1 to 1.5 |
| Howitzer | 1.5 to 2 |

When measured income is in, re-derive prices from this table rather than nudging numbers by feel.

### Crystals

**[Judgment]** Crystals should be roughly 20% to 35% of total income over a match. Below that, nobody bothers with them. Above that, kills stop mattering. Put the purple (250) crystals in the inner rings so they pull armies toward contested ground. Respawn timers: blue 45 s, red 75 s, purple 120 s as a starting point.

## 5. Supply

**[Spec]** Cap 50, +5 per bunker, +10 per depot, bunkers pause at the cap. Build thread: hard cap 200 per player.

**[Judgment]** Supply is the real economy of this game. Since units are free, supply decides army size, and the cap is reached in about two minutes with one Trooper bunker. Consequences:

- **[Original ZC, high]** Observed armies were 30 to 40 units early, about 55 at 20:00, and 65 to 105 after 40:00, with the cap binding for long stretches. Expect real armies far below the 200 hard cap (D20).
- Depots are an early decision, not a late one. The onboarding plan should tell new players when they hit the cap ("Supply full: build a depot or go fight").
- The 200 cap is a natural catch-up mechanic **[Researched: population caps force attacks before a lead compounds, and let the loser rebuild faster than the winner can grow]**. A capped leader stops growing while a trailing player keeps producing.
- Show "paused at cap" on bunkers visually (dim spawn ring), so players notice wasted production.

## 6. Upgrades

**[Spec]** Weapons and armor per unit type, 10 levels, rising cost. Bunker health. Six one-time researches. Apply instantly to existing and future units.

### Formulas

**[Judgment]** Flat armor (StarCraft style, minus N damage per hit) is dangerous here: Trooper damage is only 6, so 10 armor levels would make Troopers useless against a player who only bought armor. Use percentage scaling instead:

- Weapons level w: damage x `(1 + 0.10 w)`.
- Armor level a: damage taken x `1 / (1 + 0.10 a)`, which is +10% effective HP per level.
- Shield tower aura: counts as +2 armor levels for allies in range.
- Bunker health level: +10% max HP per level (500 at base).

These give weapons and armor equal value under the square law, so neither is a trap choice.

### Costs

**[Judgment]** Linear growth: `cost(n) = base + step x (n - 1)` for level n.

| Unit type | Base | Step | Total for 10 levels |
| --- | --- | --- | --- |
| Trooper | 50 | 25 | 1,625 |
| Raider | 60 | 30 | 1,950 |
| Brute | 75 | 35 | 2,325 |
| Sniper | 90 | 45 | 2,925 |
| Howitzer | 100 | 50 | 3,250 |
| Bunker health | 100 | 50 | 3,250 |

Linear rather than exponential so the last levels stay reachable in a 20 minute match. A full set for one unit type (weapons and armor) costs about 3,000 to 6,000, so players have to choose what to invest in. That choice is good for depth.

**[Original ZC, M]** A strong league player opens with upgrades across five types to 5/5/3/2/2 before a second bunker at about 6 minutes, and prefers upgrades over a fourth bunker because "they can kill bunkers but they can't kill your upgrades". So in the original, early levels are cheap enough to buy many in the first minutes, and upgrades are the main mineral sink. The costs above are probably too expensive for that style. If Noah wants that tension (D13), lower `base` so the first three levels of a type cost about one income minute together.

**[Original ZC, medium]** Casted pro games confirm the pattern: early upgrades cost about 50 per level (our Trooper base is also 50), players reach about 10 in each track by 14 minutes, and banking minerals at low upgrade levels is called "a really, really bad build". Second bunker at about 5 to 6 minutes, third at 9 to 10, about 5 by 20 minutes.

**[Judgment]** The permanence point matters for snowball: upgrades cannot be destroyed, bunkers can. A player who loses bunkers keeps their upgrades, which is a built-in comeback mechanic. Keep it.

### One-time research starting values

**[Judgment]**, all in config:

| Research | Effect | Cost |
| --- | --- | --- |
| Stim | Trooper and Brute attack cooldown x 0.67 | 300 |
| Combat shield | Trooper +10 HP | 200 |
| Nitro packs | Raider speed +30% | 200 |
| Stronger slow | Brute slow from 30% to 50%, 1.5 s | 250 |
| Siege range | Howitzer range +2 | 300 |
| Splash radius | Howitzer splash radius +25% | 300 (watch this one, see D11) |

## 7. Nuke

**[Spec]** 90 s cooldown, 3 s warning seen by everyone, 7,500 damage at center with linear falloff, hits everything, kills pay bounty.

**[Judgment]** Recommended radius 8 world units. Damage at distance d is `7500 x (1 - d / 8)`. With that radius:

- Any infantry unit within about 7.8 units dies, so the whole circle is lethal to infantry.
- A full-health bunker (5,000) dies if its center is within 2.7 units of the impact. That is the problem in D4: every player starts with one bunker, so a free 90 s nuke could eliminate players very early.

**[Original ZC, high]** In the original, the bunker shows 50,000 hp, so a nuke's 7,500 does at most 15% of a bunker. The nuke there is an anti-army and pressure tool.

Recommendations (pending D3 and D4): structures take 15% nuke damage (keeps the original ratio: at most 1,125 against a 5,000 hp bunker), the first nuke is available at 3:00, and the target must be in vision. Make the warning marker the loudest thing on screen and minimap (see visual-style.md), so a nuke is always dodgeable by a player who is paying attention.

## 8. Snowball and comeback

**[Researched]** Sources agree on a few points:

- Snowball comes from positive feedback (winning makes winning easier). It is acceptable when it ends the game quickly once the result is clear. It is bad when a player is still alive but cannot affect the result.
- Comebacks should be earned through the leader's mistakes, not handed out. Anti-snowball effects should be subtle so the leader does not feel punished.
- Defender's advantage should be strong early and fade later.

How Zone Control already handles this **[Judgment]**:

| Force | Direction | Notes |
| --- | --- | --- |
| Kills pay minerals | Snowball | The winner of a fight earns more. |
| Inner rings spawn better units | Snowball | The player who holds the center gets stronger. |
| Square law blobs | Snowball | The bigger army wins by more. |
| Reinforcement distance | Comeback | Units spawn at home bunkers, so the defender reinforces faster. A natural defender's advantage that fades as the attacker builds forward bunkers. |
| Supply cap 200 | Comeback | The leader stops growing. |
| FFA third parties | Comeback | Two players fighting are both weaker for the third. |
| Splash and nuke vs blobs | Comeback | Big clumped armies are the best nuke targets. |
| Higher bounty for higher tiers | Comeback | Killing the leader's Snipers pays more than they earn killing Troopers. |
| Leader draws attacks | Comeback | [Original ZC, medium] In casted pro games, being far ahead on score draws everyone onto you. Works vs AI only if the AI notices the leader (ai.md). |
| Elimination kills the loser's units | Ends games | A player with no bunkers is out, which keeps matches on time. |

Do not add explicit rubber-banding (income bonus for the player who is behind) without measured evidence that games stall or snowball too early. If it is ever needed, prefer a small bounty bonus for killing units of the player with the most bunkers. It is earned, and it works through play.

FFA kingmaking (one player's choice decides who wins between two others) is not covered by the sources this guide found. Treat it as an open risk. The main defense is that the AI does not prefer the human as a target (see ai.md).

## 9. Map geometry

**[Judgment]** Proposed ring half-widths from the center (map is -100 to +100 on each axis):

| Zone | Half-width range | Area (square units) | Share of map |
| --- | --- | --- | --- |
| Outer ring (Troopers) | 70 to 100 | 20,400 | 51% |
| Second ring (Raiders) | 45 to 70 | 11,500 | 29% |
| Third ring (Brutes) | 22 to 45 | 6,164 | 15% |
| Center (Snipers) | 0 to 22 | 1,936 | 5% |

**[Original ZC, medium]** The original map is an open grid of tiles with no chokepoints, and fights happen on top of bunkers: early at the outer/second ring boundary, later near the center (D19).

The center is small on purpose. It should fit only a few bunkers, which makes it the most contested ground. Crossing the map at speed 3 takes about 67 seconds, and corner to center about 47 seconds. Keep travel times in mind: a retreat that takes 40 seconds is not a retreat.

## 10. Pacing targets

**[Spec]** Headless AI-vs-AI match lasts 15 to 25 simulated minutes.

**[Judgment]** Finer targets for a healthy match:

| Moment | Target |
| --- | --- |
| First fight between two players | 1:00 to 2:30 |
| First extra bunker for a typical AI | 2:30 to 4:30 ([Original ZC]: a strong player waited until about 6:00, and observed caps suggest about 3 bunkers at 20:00 in 45-minute games; see D2, D13) |
| First bunker in the third ring or center | 5:00 to 9:00 |
| First elimination | 8:00 to 14:00 |
| Winner decided | 15:00 to 25:00 (median near 20:00) |
| Matches hitting a 35 minute timeout | under 2% |

If matches run long, first check: bunker HP, bunker kill bounty, and whether the AI retreats too readily. If they run short, check: nuke against structures, early bunker cost, and the outer-ring defender's advantage.
