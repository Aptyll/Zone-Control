# AI design

> **Updated 2026-12-24.** The rules now match the original game ([original-reference.md](original-reference.md)). What the AI really uses is the `AI` block in `src/config.ts` and `src/sim/ai.ts`. Since then: army value is counted in healthy Troopers; a nuke costs 3,500, so AIs keep their first one until 8 to 15 minutes in (`nukeFrom`) unless a bunker is about to fall; Easy leaves the human alone for 3 minutes. The older numbers below are history. Spending, guns and partners were rebuilt later the same day, see "How it plays now". **Known weak spots [Measured]:** most matches still end before anyone affords a Howitzer or a second nuke.

**[Spec]** Three difficulty levels. Each AI rallies toward its target, attack-moves at the weakest reachable enemy bunker, retreats when its local army value is under 60% of the enemy's, buys a bunker in the innermost ring it can hold or else the cheapest upgrade, nukes large enemy clumps or low bunkers but never its own army, and grabs crystals with a few idle units. No vision or income cheats at normal difficulty.

Tags are explained in [../DESIGN.md](../DESIGN.md).

## How it plays now

- **Saving up.** Each computer player draws a style per match (`AI_STYLES`: all-rounder, expander, gunner, elite army and nukes) and saves for one goal at a time, weighted by that style and by how soon it can afford it. A player with one bunker always saves for a second.
- **Howitzers** follow the army, dig in once a building is in range, and stay on that building until it falls.
- **Partners** join a fight near their army and an attack on a bunker at every difficulty (`AI_DEFEND`). From 8:00 they send minerals (`AI_SHARE`): to a partner on its last bunker, when they are far ahead, or when they have more than they need.
- Two computer partners join each other's fight only on their own side of the board. Without that rule they dragged each other into enemy bases with everything they had. A human partner is followed anywhere.

What sets the levels apart (all in `AI` in `src/config.ts`, none of it changes stats, income or vision):

| | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Attacks | Waves of 18, a minute apart, the rest stay home | Everyone | Everyone |
| A human's bunkers, or their partner's | Left alone for 10 game minutes | No grace | No grace |
| Fights for the center | No | Yes | Yes |
| Bunkers | At most 3, and 30 s between purchases | No limit | No limit |
| Soldiers under 40% health | Fight on | Fight on | Step back for a few seconds |
| Weak enemies | Shot at random | Shot at random | Up to 10 soldiers aim at one |
| Soldiers inside bunkers under attack | No | No | Yes |

On Easy a human's partner plays at Normal strength (`levelFor`).

## Goals

1. **Fun to play against, not optimal.** [Judgment] The AI exists to create good fights for the human. It should be readable: a player should be able to guess what it will do next.
2. **Fair.** [Spec] It only knows what its units and structures can see, plus what it explored before (last seen positions, which may be stale).
3. **Owner-neutral.** [Judgment] The AI scores targets the same way whether they belong to the human or another AI. Three AIs ganging up on the human is the fastest way to make a new player quit. Distance and weakness should decide targets, not ownership.
4. **Cheap to run.** [Spec + Judgment] AI decisions run on a slower clock than the 30 Hz simulation (see difficulty table) and use the same spatial hash and flow fields as everything else.

## Army value

**[Judgment, from the Lanchester model in balance.md]** Value of one unit:

```
value = sqrt(DPS x HP) x sqrt(weaponMult x armorMult) x hpFraction
```

where `weaponMult = 1 + 0.10 x weaponLevel`, `armorMult = 1 + 0.10 x armorLevel`, and `hpFraction` is current HP over max HP. Local army value is the sum over units within a radius (suggest 15 units) of the fight center.

Note on the 60% rule: it compares sums of value, which is linear. In square-law strength terms, 60% value means `0.6² = 36%` strength, so an AI at 60% value is losing badly. That makes the spec threshold a reasonable "this fight is lost" signal. Include counter multipliers when composition is lopsided (for example, Brutes facing mostly Raiders count 1.5x).

## Behaviors

### Target selection

**[Judgment]** Score each known enemy bunker:

```
score = (1 - hpFraction) x 2 + 1 / (1 + pathDistance / 50) - threatNearTarget / ownArmyValue
```

Pick the highest score, but keep the current target for at least 20 seconds unless it dies or becomes clearly unreachable (hysteresis avoids flip-flopping armies). "Reachable" means the flow field reaches it and the AI's army can get there in under about 60 seconds.

### Partners (2v2v2v2)

A computer player treats an attack on its partner's bunker like one on its own, only a little less urgent (`AI_DEFEND.partnerShare`), and prefers a target where its partner already has a real force (`joinPartner`, `joinMin`). It never nukes near a partner's building, and it spares a partner's soldiers (see [Nuke](#nuke)).

### A person's partner

`Teamwork` in `src/sim/partner.ts`, numbers in `AI_PARTNER`. A computer that plays beside a person listens to that person's signals and gives its own. Between two computers none of this runs, so AI against AI matches play exactly as before.

| It hears | It does |
| --- | --- |
| Attack here | Collects at least `minArmy` soldiers, goes to the person's army first when that is on the way, attacks with it, and stays loyal longer than it would for itself |
| Defend here | Comes at once and stays until it has been calm there |
| Look here, On my way | Goes there for a moment |
| Pull back | Retreats, and does not attack again right away |

Its builder also repairs the person's buildings, from its own minerals, as the original lets partners do: once its own are fine and no enemies are near.

Its own bunker comes first when that is in real trouble. It answers every request: on the way, needs more soldiers first, has to defend first. By itself it asks for help when a bunker is about to fall, says where it attacks, and says when it falls back, never more often than `sayAgain` allows.

Nobody has to know about signals to get its help. When at least `joinFrom` soldiers and `joinShare` of the person's army go to an enemy bunker, it says that it is on the way and goes along. When they leave, it leaves too, except when it is there and winning: then it finishes the bunker. A signal always goes before what it guesses, and it does not leave an attack of its own in the middle of the fight.

An attack together can fail. Once it has lost a good part of its army and the enemies near the target are clearly stronger (`lostArmy`, `lostFight`), it says that it falls back, saves the rest, and does not go along again for `restAfter` seconds unless asked. This is judged where the fight is. The rule under [Retreat with hysteresis](#retreat-with-hysteresis) looks around the middle of the whole army, which new soldiers at home pull away from the front.

Measured on 2026-12-25 with scripted matches: a person's army attacks the nearest enemy bunker at minute 5, twelve seeds each on Easy and Normal. How often the bunker fell within three game minutes:

| | With a signal | Without |
| --- | --- | --- |
| Only answers signals | 15 of 24 | 0 of 24 |
| Also goes along by itself | 16 of 24 | 12 of 24 |

A script is not a person, so treat this as "it comes in time now", not as a win rate.

### Retreat with hysteresis

**[Judgment]**

- Retreat when local value is below 60% of nearby enemy value **[Spec]**.
- Re-engage only when above 90%, or when reinforcements bring the army to at least 1.2x its value at the moment of retreat.
- Commit to any decision for at least 4 seconds.

Without hysteresis, armies oscillate at the threshold and look broken.

### Spending

**[Spec + Judgment]**

1. If minerals cover a bunker and there is a buildable spot in a ring the AI "holds" (its army value near the spot is above 1.2x the visible enemy value there), buy the bunker in the innermost such ring.
2. If at supply cap with fewer than 2 depots per 3 bunkers, buy a depot.
3. Otherwise buy the cheapest upgrade among the unit types it currently has, keeping weapons and armor levels within one of each other.
4. Keep a small reserve (about 50) so the builder can react.

### Nuke

**[Ours]** As built since 2026-12-25: every soldier of its own side in the blast counts against the enemies in it, its own and a computer partner's 1.5 times, a person's 3 times (`AI_NUKE`), and so does a friend who walks into the blast within 1.5 seconds. The nuke lands without a warning, so nobody can step aside. While the builder is on its way it checks again at every decision, and turns back when friends have moved in. Before, a partner's soldiers did not count: in two test matches 16 nukes killed 51 of them, now none. Match length stayed the same (24 minutes on Normal, 22 matches each).

**[Spec + Judgment]** Evaluate nuke targets every 2 seconds: sum enemy unit value plus enemy structure damage within the radius, minus 3x the value of its own units in the radius plus the radius over 3 seconds of their current movement. Fire only if the result is high and its own value in the area is zero. Never target its own army.

### Lessons from the original's pro play

**[Original ZC, medium unless noted]** From casted pro matches (research-notes.md). Use these to make the AI play like a person, not to make it optimal.

- **Save the nuke for big moments.** Strong players do not nuke early. They nuke to break a tank push, to open their own push, or right after the enemy's nuke lands. Suggested rule: on Normal and Hard, only nuke when the target value is at least 2x a typical early army, or when 2 or more Howitzers are in the radius.
- **Protect and hunt builders.** The builder carries the nuke and can be sniped. Kill an enemy builder when it walks near your army (35 bounty, D10); keep your own builder behind your army, and retreat it when enemies approach.
- **Expand behind the army, not in front of it.** Strong players place new bunkers outward in their own lane and hold the center with army (D23). Gate expansion on supply: do not buy a second bunker below about 40 supply used, or while weaker than the nearest neighbor.
- **Upgrade early, do not bank.** Spend early minerals on cheap upgrades (speed and armor first, if those tracks exist); banking at low levels was called a "really bad build".
- **Notice the leader.** Being far ahead draws everyone onto you. On Normal and Hard, add a target-score bonus against the player with the most bunkers (owner-neutral: it applies equally to the human and AIs). This is the natural anti-snowball of the original.
- **Do not be first to die.** When an AI is the weakest player, it should defend and trade efficiently rather than attack.
- **Kill Howitzers before they set up.** Prefer fast units (Raiders) against Howitzers that are moving or unprotected by a shield tower.

### Crystals

**[Spec]** Send 2 to 4 idle units (prefer Raiders, which are fast) to the nearest visible crystal not near a known enemy army.

## Difficulty levels

**[Judgment]** Difficulty changes decision quality and speed, not stats. Normal and below never cheat.

| Setting | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Decision interval | 2.0 s | 1.0 s | 0.5 s |
| Retreat threshold | 0.45 (fights too long) | 0.60 [Spec] | 0.65 (cautious, but re-engages smarter) |
| Upgrades | Random among affordable | Keeps levels even | Prioritizes the unit types it has most of |
| Bunker placement | Outer and second ring only for the first 8 minutes | Innermost holdable | Innermost holdable, contests center early |
| Nuke | Not at the human before 6:00, misses moving targets | Spec rules | Leads moving targets |
| Grace period | No attacks on the human for 90 s (D9) | None | None |
| Focus fire | No | No | Attack-moves at the weakest group |
| Vision and income | Fair | Fair | Fair |

If a harder level is ever needed and fair play cannot reach it, add it as a separate, clearly labeled "Brutal" level with an income bonus, rather than making Hard secretly cheat.

## Testing the AI

See [balance-testing.md](balance-testing.md). AI changes need the same before-and-after runs as balance changes, because the AI is the only player in headless tests. A balance problem and an AI problem look the same in the numbers, so change one at a time.
