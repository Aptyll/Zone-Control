# AI design

> **Updated 2026-12-25.** The rules match the original game ([original-reference.md](original-reference.md)). What the AI really does is in `src/sim/ai.ts`, and its numbers are the `AI` blocks in `src/config.ts`. "How it plays now" and everything up to [Goals](#goals) describe that. Further down are the design ideas it grew from; where they give other numbers, they are history.

**[Spec]** Three difficulty levels. Each AI rallies toward its target, attack-moves at the weakest reachable enemy bunker, retreats when its local army value is under 60% of the enemy's, buys a bunker in the innermost ring it can hold or else the cheapest upgrade, nukes large enemy clumps or low bunkers but never its own army, and grabs crystals with a few idle units. No vision or income cheats at normal difficulty.

Tags are explained in [../DESIGN.md](../DESIGN.md).

## How it plays now

**The army** (numbers in `AI_FIGHT`). Soldiers are free and only the supply limit is scarce, so a good player has a full army nearly all the time and never sends soldiers in one by one. Until 2026-12-25 ours did, see [What made matches short](#what-made-matches-short).

- **Collect, then go.** The army fills up between its front bunker and the center, farther out the fuller it is, and goes out once the supply limit is nearly reached (`attackFill`). With too few left (`keepFill`) it comes home to fill up again, unless nobody is in the way.
- **Arrive together.** An army collects before it attacks a bunker and goes in once most of it is there. New soldiers walk to the collecting point and go to the front as a group. On Easy it meets a little before the enemy bunker (`meetBefore`). On Normal and Hard it is a [push](#a-push).
- **Leave lost fights early.** It counts both partners' soldiers, and enemies that are busy with somebody else count less. At bad odds (`retreatRatio`) it runs to the safest bunker of the team. It also leaves when it loses soldiers fast and kills few (`tollShare`), because most of the enemies around the center are hidden by the steam and at a Howitzer's range nobody sees them. With a partner at its side it counts what both lost and killed: whoever waits behind [the front row](movement.md#the-front-row) kills nobody, and would leave a fight that the team is winning.
- **Recover first.** A beaten army goes to a bunker and stays there until it has most of the soldiers it goes out with (`recover`). Until 2026-12-25 it stepped back for 4 seconds and walked into the same enemies again, more than twice a minute.
- **Do not feed a siege.** It defends a bunker when it has a chance to (`defendRatio`), or when the bunker is the last one or about to fall. Otherwise it collects somewhere safe first. Meanwhile the builder drops sentry turrets beside the bunker (`AI_TURRET`), and a nuke may hit the besiegers if the bunker survives it.
- **Dig in once a team is out.** From then on Normal fills every bunker that has enemies around with soldiers, which Hard does from the start (`garrisonFrom`). They shoot out and cannot be hit, so each is worth about four outside. When the enemies are gone they come out and go along with the army again (`clearSeconds`, `clearRadius`). That keeps the rest of the match [open for longer](#what-an-early-knockout-costs-and-what-wins-it-back).
- **Pick weak targets.** Low health makes a bunker more attractive, and so does being one of the last of its player (`finish`), whoever owns it. On Normal and Hard so do [few defenders](#a-push).
- **Read the scoreboard.** A team that runs away with the match is a better target the farther its score is above the average (`strongTeam`), as in the recorded matches, where "being far ahead on score draws everyone onto you". Without that, one team earned five times as much as the others from minute 20 on, and ran over everybody. A person's team is left out, so the computers never gang up on a person.
- **Fight for the center.** An army with nothing to attack goes there, because kills are the income. On Easy that is a group of 18 (`attackWave`) and the next one leaves a minute after it is gone (`wavePause`), while the rest stay home. Until 2026-12-25 the whole army stayed home on Easy, so a beginner stood in an empty center, and every early attack on a bunker ran into 50 soldiers ([onboarding.md](onboarding.md#easy-difficulty-as-an-onboarding-tool) has the numbers).

### A push

**[Ours, after what casters say about real matches]** How Normal and Hard attack a bunker (`plansAttacks`; numbers in `AI_PUSH`, `AI_SCOUT` and `AI_PREY`). Easy does none of this.

- **Whom.** From 8:00 on everybody goes for the same team: the one with the lowest score while all four stand, and the strongest once three are left. That is what the casters describe: nobody wants to be the first team to die, and after the first elimination it is four against two. A team with a person on it is never the one.
- **Whether.** A computer player keeps count of every enemy army like a person does (`src/sim/scout.ts`): the soldiers it saw, minus those it saw die. Out of sight, an army goes back to its usual size, which depends on what everybody can know: how many bunkers that player has, and how its team stands on the scoreboard (`usual`). It goes where its team should be at least one and a half times as strong as the defenders (`odds`), and goes on with an attack down to about even (`hold`). Once its army stands beside a bunker it goes by the defenders it finds there. While two teams go for the strongest one, each expects only a part of that team's army (`shared`), which cannot be everywhere at once.
- **Together.** The army collects in front of its team's bunker closest to the target and goes in from there. Its computer partner comes along: each tells the other where it goes, with the signal that people use, and waits three seconds for the answer (`answer`). No enemy sees it. They go in when both are there, or as soon as one of them has gone in.
- **With a nuke.** Whoever has one brings it: the builder walks behind the front row, and the attack opens with it.
- **At the bunker.** Soldiers shoot at soldiers before buildings, as in StarCraft II, and the army lets them: it beats the defenders first. Only when the bunker would fall within five seconds (`soon`) does everybody shoot at it, whoever else is there. Sending a part of the army at the bunker while defenders still stand sounds clever and loses both the fight and the bunker.
- **To the end.** Only a threat at home nearly as strong as the push turns it around (`turnBack`). Who is still at home defends. A team that is down to three bunkers gets finished, with half an army and without waiting for the partner (`nearlyOut`).

[Why nobody fell before the end](#why-nobody-fell-before-the-end) has the measurements.

### Easy is careless at first

**[Measured, Noah asked for it on 2026-12-25]** In pairs on Easy, a computer player sends nearly everybody to the middle in waves of 40, does not hurry home to save a bunker, and calls no nuke to save one (`AI.easy.early`). That lasts for 8 game minutes, or until the first building falls to a person's team. From then on everybody plays Easy as before. So the first attack works, and the match does not get shorter. Stats, income and vision stay the same, and so do Normal, Hard and the free for all.

`tools/first-attack.ts`, 40 matches each: a full army and no upgrades, sent to the nearest enemy bunker.

| | Before | Careless |
| --- | --- | --- |
| Attacks from the first full army on: a bunker falls within 4:30 | 21 of 40 | 38 of 40 |
| Stays home until 4:00 first: a bunker falls by 8:30 | 7 of 40 | 38 of 40 |

What was tried on the way: bigger waves alone changed nothing (17 of 40), and neither did not defending alone (15 of 40), because the armies came back to help their partner. All three together did it. Without the end at the first fallen building, a fast attacker won whole matches after 8 game minutes. With it, it takes 12, against 11 before.

**Everything else**

- **Saving up.** Each computer player draws a style per match (`AI_STYLES`) and saves for one goal at a time, weighted by that style and by how soon it can afford it. A player with one bunker always saves for a second. After that the expander wants four bunkers before anything else, and the gunner an elite bunker and a Howitzer, for which it buys fewer upgrades. The all-rounder and the player with the elite army and the nukes have no fixed plan. With as many Howitzers as its supply caches allow, it saves for an expanded cache, which makes room for one more (`nextHowitzer`).
- **Upgrades.** It buys the one with the lowest price for its worth (`AI_UPGRADES`), out of a fixed share of everything it earns.
- **Spare money.** What is left beside the goal buys what needs no builder (a nuke, elite bunkers, bigger supply caches) and one more builder (`spendSpare`). Without that, two rich players could trade bunkers for more than an hour while 20,000 minerals lay around.
- **Nukes.** Each computer player draws its own moment for the nuke it starts with (`nukeFrom`, `nukeSpread`) and then waits for a big crowd (`nukeMinValue`). Only a bunker about to fall makes it use the nuke earlier, and for less. Until 2026-12-25 nearly all eight came in the same minute, at 10:00.
- **Howitzers** (numbers in `AI_GUNS`) stand behind the soldiers and are dug in before the enemy is there, because digging in takes 4 seconds. An enemy building in range goes first, and they stay on it until it falls. In a lost fight they leave while there is time to pack up, and go on shooting when there is not. They are never sent out alone against a raid, and builders repair them.
- **Partners** join a fight near their army and an attack on a bunker at every difficulty (`AI_DEFEND`). From 8:00 they send minerals (`AI_SHARE`): to a partner on its last bunker, when they are far ahead, or when they have more than they need.
- Two computer partners join each other's fight only on their own side of the board, and only when it can still be won. Without the first rule they dragged each other into enemy bases with everything they had. A human partner is followed anywhere. On a [push](#a-push) they go together, and neither leaves it for a fight of the other somewhere else.

What sets the levels apart (all in `AI` in `src/config.ts`, none of it changes stats, income or vision):

| | Easy | Normal | Hard |
| --- | --- | --- | --- |
| Attacks | Waves of 18, a minute apart, the rest stay home. [Careless at first](#easy-is-careless-at-first) | Everyone | Everyone |
| Goes out with | Half an army | 85% of the supply limit | 90% |
| Leaves a fight | At 40% of the enemies' strength, never because of its losses | At 75%, or when it loses soldiers for nothing | The same |
| Bunker under siege | No turrets, no nuke at home | Turrets, and a nuke if the bunker survives it | The same |
| Attacks on bunkers | Straight at the closest weak one | [Planned](#a-push) | Planned |
| First nuke | 15:00 to 25:00 | 8:00 to 20:00 | 7:00 to 17:00 |
| Money left beside its goal | Lies around | Spent | Spent |
| A human's bunkers, or their partner's | Left alone for 10 game minutes | No grace | No grace |
| Fights for the center | With a wave | With everyone | With everyone |
| Bunkers | At most 3, and 30 s between purchases | No limit | No limit |
| Soldiers under 40% health | Fight on | Fight on | Step back for a few seconds |
| Weak enemies | Shot at random | Shot at random | Up to 10 soldiers aim at one |
| Soldiers inside bunkers under attack | No | As many as fit, once a team is out | As many as fit |

These are the levels of the enemies. The computer partner of a person plays [one level above them](#a-persons-partner).

## What made matches short

**[Measured]** 2026-12-25, all-computer 2v2v2v2 on Normal, eight matches per row, medians in game minutes. The day before, the computer players had become more aggressive, and their matches shrank from about 41 minutes to 25, with armies far smaller than in the recorded matches of the original.

| | Length | Second bunker |
| --- | --- | --- |
| The aggressive version | 29 | 7 |
| The same, but idle soldiers do not help each other | 33 | 7 |
| The same, also without joining a partner's fight or attack, sharing, and the new way of saving | 40 | 7 |
| The aggressive version without the fight for the center | 26 | 15 |
| After the change | 43 | 7 |

So it was neither the rules nor the economy: those are the same in every row. Going back was no answer, though. Soldiers that help each other are part of how StarCraft II plays, partners who fight together are the point of the default mode, and without the fight for the center nobody can pay for a second bunker in time (real players: 7 to 8). What the computer players did together, they did badly:

- The army went out with 35 soldiers, whatever was waiting for it, and turned back only when it was nearly dead.
- New soldiers walked to the front one by one, and died one by one.
- Any siege pulled the whole army home, again one by one, into an enemy that was already standing there.
- Around the center the steam hides most of an enemy army, so the computer kept fighting a handful of visible soldiers while forty were shooting.

## Why nobody fell before the end

**[Measured]** 2026-12-25, all-computer 2v2v2v2 on Normal. In the original the first team falls in the middle part of a match, somewhere between minutes 7 and 28 of the game clock ([research-notes.md](research-notes.md)). Ours fell at minute 37 or later, 44 since [the front row](movement.md#the-front-row) stands firm, and in 57 of 58 matches only once one team had run away with it. The rest of the match took a few minutes. The attacks were the reason, as logs of every attack, every siege and every guess about an enemy army showed. The numbers come from versions along the way, so some already include the rows above them.

| What they did | How we know | Now |
| --- | --- | --- |
| Went in alone and in pieces | Of the 51 soldiers of the first partner 25 were at the bunker, of the 46 of the second 11 | Both collect in front of their own bunker and go in together |
| Did not wait for each other | When one went in, the other went on waiting at the meeting point, for 29% of the siege | It answers within three seconds, and follows when the first one goes in |
| Turned around for every raid at home | They left a bunker at 26% health with 78 soldiers beside it | Only for a threat nearly as strong as the attack |
| Took the weak for strong, and the strong for weak | A player with one bunker left had 15 soldiers and was counted at 44. One with six bunkers had 79 and was counted at 53 | The count goes by bunkers and scoreboard while nobody sees that army. Correlation with the truth 0.64, was 0.39 (22,000 guesses) |
| Left the weakest team alone | Of all bunkers that fell between minutes 8 and 26, 18% were its own, less than a fair quarter | From 8:00 on everybody goes for the team with the lowest score |
| Spent nukes on armies in the open | Casters: strong players keep them to open an attack | So do ours |

**Now** a team is out by minute 28 in 15 of 24 matches, before it was in 2. It falls while three others are still in the race: the best team earns 40% of all income then, not 65%. And no match drags on for more than 70 minutes any more, which 2 of 24 did. All numbers are under [Match pace](balance-testing.md#3-match-pace).

A person's team is never the one everybody goes for. A scripted beginner on Normal (`tools/beginner.ts`) was on the first team to fall in 4 of 8 matches before, and in none of 6 now. It lost all 6 later on, and 5 of the 8 before, which may be chance. On Easy only a person's own partner plans its attacks. The beginner still wins there every time, after 23 game minutes as before (6 matches each), and a [first attack](#easy-is-careless-at-first) still works in 77 of 80 matches.

### What an early knockout costs, and what wins it back

Better attacks alone made the whole match 12 minutes shorter: 36 instead of 48. Kills are about four fifths of a computer player's income, and whoever attacks a bunker gains by it. In six matches the strongest team killed 2.3 soldiers for each one it lost there, the others 1.5. So the better everybody attacks, the faster one team pulls away.

What was missing was a defense to go with it, and the original has one that costs nothing: up to four soldiers inside each bunker. **[Measured]** 60 attackers against a bunker, without new soldiers, ten fights each:

| Defenders | Attackers left |
| --- | --- |
| 30 outside | 39 |
| 30, one of them inside | 36, as with 34 outside |
| 30, two of them inside | 32, as with 38 outside |
| 30, four of them inside | 27, as with 42 outside |

Only Hard used that. How whole matches between eight Normal computers go with it, on the same seeds:

| Soldiers inside every bunker that is attacked | Matches | First team out | End | Open for how long after the first knockout | Then until the end |
| --- | --- | --- | --- | --- | --- |
| None | 24 | 27 | 36 | 5 minutes | 6 minutes |
| Two, once a team is out, for good | 24 | 27 | 40 | 8 minutes | 7 minutes |
| As many as fit (four), once a team is out, for good | 24 | 27 | 42 | 8 minutes | 9 minutes |
| **As many as fit, once a team is out, until the enemies are gone** | 24 | 27 | 41, one undecided after 70 | 9 minutes | 7 minutes |
| As many as fit, from the start, for good | 8 | 50 | over 59, two of them undecided after 70 | 3 minutes | 6 minutes |
| The same, but only against a team with 1.3 times the average score | 10 | 30, without it 26 | 42, without it 34 | 3 minutes | 7 minutes |

A match is open until one team earns more than half of everything for good.

- **"For good" was a mistake that Hard made all along.** Nothing ever told soldiers to come out again. In two matches a quarter of all soldiers sat in bunkers, two thirds of them with no enemy within 35 units. Now it is a tenth, nearly all with somebody to shoot at.
- **From the start** nobody falls any more before one team has run away with the match, as before the planned attacks.
- **Only against the team that is far ahead** helps whoever is behind the most. But that team is usually the one that knocks out the first, so the first knockout came later.
- **It cannot save a match that is lost.** The gain was 5 minutes on average, give or take 2, in the matches that were still open when the first team fell, and 2 in those that one team had won by then.

Before that we tried to win the time back in other ways. None did it for certain:

| Tried | Matches | First team out | End |
| --- | --- | --- | --- |
| Goes only where its team is 1.5 times as strong, as now | 24 | 27 | 36 |
| Goes where it is 1.2 times as strong, later on a little less | 5 | 24 to 27 | 32 |
| Only where it is 1.8 or 2 times as strong | 13 | 23 to 31 | 36 to 38 |
| Everybody turns on a team 25% ahead of the average while four teams stand | 4 | 38 | 45 |
| The same at 50% ahead | 5 | 21 | 35 |
| The strongest team leaves the weakest one to the others | 4 | 29 | 36 |
| Each rank goes for another team | 8 | 29 to 30 | 35 to 36 |
| Everybody who goes for the strongest team strikes at the same moment | 9 | 24 to 27 | 35 to 43 |
| A team that is 20% ahead stays home until 35:00 | 8 | 22 to 34 | 39 to 45, but the match was often decided long before |
| Nobody builds in the center, or not before 28:00 | 16 | 24 | 38 to 40 |
| Everybody goes for a bunker in the center | 8 | 27 | 36 |
| A team that is behind saves for Howitzers, and keeps one at home | 8 | 25 to 26 | 32 to 33 |
| Everybody saves for Howitzers from 12:00 on | 8 | 28 | 34 |
| Turrets as soon as soldiers beside a bunker are shot at, and a shield tower at every bunker | 8 | 19 | 32 |

Medians for the first team, means for the end. Read it with care: the mean of 24 matches is off by up to 3 minutes, of 8 by 6, of 4 by 8 or more, so the rows cannot be ranked. To see a difference of 5 minutes takes about 50 matches a side.

Some of these say something about the game all the same. The team that held a bunker in the center the longest, and with it the Snipers, led in all six matches that were looked at. But it holds it because it was ahead already: when nobody may build there (D23), matches go the same way. Cheap defense is worth a lot in one fight: with 30 defenders against 60 attackers at a bunker, 11 attackers are left at the end. One turret makes that 3, a shield tower 7, and one Howitzer that is dug in none. In whole matches none of it made the weak last longer, as far as 8 matches each can tell.

### Tried and dropped

**[Measured]** 2026-12-25, so that nobody has to try these again without a new idea. Shares are of all minerals earned by both sides when two pairs with the change meet two without it (`tools/ai-against.ts`, 12 to 24 matches, noise 1 to 3 points). Match lengths are medians of 8 matches, with a lot of luck in them.

- **A siege**: the soldiers stop beside the Howitzer and shield it, instead of going in. No stronger than going in (53.5% against 53.6%).
- **Everybody wants the first elite bunker more**, to get to Howitzers sooner. Weaker at 20:00 (58.2% against 61.3%). Only the gunner does it now, which costs it nothing (each style alone gets 45 to 47% at 25:00 against the usual mix of styles).
- **No second Howitzer.** A computer player saves for the supply cache that makes room for one more (`nextHowitzer`). That makes it neither stronger nor weaker (51.1% at 35:00, give or take 2.4), but there are more than twice as many Howitzers on the board by then, so it stays in.
- **Supply caches earlier**, once 70% of the supply limit is used instead of 96%. Armies at 20:00 grew from 45 to 47, and matches got 5 minutes shorter (12 each, give or take 3).
- **A longer recovery** after a lost fight, up to the full strength an army goes out with. Weaker at 20:00 (47.8% against 50.4%): the others take the center meanwhile.

**For somebody to fall earlier**, before [the reasons](#why-nobody-fell-before-the-end) were known. Each of these did that, but the strongest team ate the one that fell and won a few minutes later, so the whole match became too short:

- One impatient pair per match, which goes out with half an army and does not count its losses: first out at 29, over at 32.
- Everybody finishes off the team with the lowest score, and one pair plays worse than the rest: 28 and 34.
- The same, but only the teams that are behind go for it: 34 and 37, or without the weaker pair 40 and 43, no different from now.
- One pair plays worse, and nobody is drawn to it: it still falls at the end like everybody, 42 and 44.

**And on the way to the attacks of today:**

- **A part of the army shoots at the bunker while the rest fights its defenders.** In 48 small scenes (12 to 60 defenders, different health and sides) 26 bunkers fell within 45 seconds, and 40 when everybody just fought. With defenders that think as well it was 21 against 33. Only the last five seconds of a bunker are worth it; with eight or twelve the attack on a bunker at 12% failed every time.
- **A few soldiers shoot at the builder who repairs the bunker.** It makes up for the fire of fourteen Troopers, but it stands behind the bunker, out of reach.
- **A better defense at home.** Defenders lose about 1.4 soldiers for each attacker, even when more of them are near the bunker, and three to four while they run away there. So: no running away beside an own bunker, a bunker counts as attacked as soon as its soldiers are, and nobody walks past enemies on the way to a meeting point. All three together changed the losses a little (1.3) and the strength not at all (47.8% of all minerals at 20:00 against the version without them, give or take 3.4). Sending the defenders at the enemy instead of to their bunker made the losses worse (1.5).
- **Counting on the soldiers an enemy makes while the army walks there.** Fewer attacks, and nobody fell earlier (2 of 8 matches by minute 26, against 5 of 8 without). The usual size of an army covers it.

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

A computer player treats an attack on its partner's bunker like one on its own, only a little less urgent (`AI_DEFEND.partnerShare`), and prefers a target where its partner already has a real force (`joinPartner`, `joinMin`). It nukes next to its own building or a computer partner's only to break a siege, and only when the building survives the blast; next to a person's building it never does. It spares a partner's soldiers (see [Nuke](#nuke)).

### A person's partner

`Teamwork` in `src/sim/partner.ts`, numbers in `AI_PARTNER`. A computer that plays beside a person listens to that person's signals and gives its own. Between two computers none of this runs. They only tell each other which bunker they go to, with the same signal ([a push](#a-push)).

**It plays one level above the enemies** (`AI_PARTNER.level`, `levelFor`): at Normal on Easy, and at Hard on Normal and Hard. Until 2026-12-25 it did so only on Easy, where a beginner always wins, and the next level was a wall. **[Measured]** A scripted beginner who follows the tips (`tools/beginner.ts`, `--partner` sets the level), 2v2v2v2 on Normal, the same 24 matches with each partner, game minutes:

| | Normal partner | Hard partner |
| --- | --- | --- |
| Matches won (6 would be a fair share for one of four teams) | 3 | 16 |
| The player's attacks on bunkers that worked | 18% | 33% |
| Attacks on the player's bunkers that worked | 45% | 37% |
| First team out, median | 27 | 23 |
| Match over, median | 40 | 32 |

The better partner takes nothing away. The player has 39 soldiers at 10:00 instead of 23 and earns 10,200 minerals by 20:00 instead of 9,000 (medians), and in the first six of these matches destroyed 17 enemy buildings each instead of 3 and made a third of the team's kills instead of 42%. And the player still decides it: one who does nothing lost 8 of 8 with the Hard partner. On Hard, where the enemies are as good as the partner, the beginner won 1 of 8. In free for all there is no partner to lean on: every match won on Easy, none of 8 on Normal, so that step is still a wall.

No single habit of Hard makes the difference. A Normal partner with only soldiers in attacked bunkers from the start won 1 of 6 matches, with only care for hurt soldiers and shared targets 2 of 8, and with only quicker decisions 2 of 8.

Online it is better than the enemies only on Easy (`seat` in `src/match/queue.ts`). Above that, two people who play together would be worse off than one person with a strong computer.

| It hears | It does |
| --- | --- |
| Attack here | Collects at least `minArmy` soldiers, goes to the person's army first when that is on the way, attacks with it, and stays loyal longer than it would for itself |
| Defend here | Comes at once and stays until it has been calm there. From there it helps in [fights close by](#a-place-to-defend), and comes back |
| Look here, On my way | Goes there for a moment |
| Pull back | Retreats, and does not attack again right away |

Its builder also repairs the person's buildings, from its own minerals, as the original lets partners do: once its own are fine and no enemies are near.

Its own bunker comes first when that is in real trouble. It answers every request: on the way, needs more soldiers first, has to defend first. By itself it asks for help when a bunker is about to fall, says where it attacks, and says when it falls back, never more often than `sayAgain` allows.

Nobody has to know about signals to get its help. When at least `joinFrom` soldiers and `joinShare` of the person's army go to an enemy bunker, it says that it is on the way and goes along. When they leave, it leaves too, except when it is there and winning: then it finishes the bunker. A signal always goes before what it guesses, and it does not leave an attack of its own in the middle of the fight.

A person whose own bunkers are gone may take over its army (`World.successor`). It gives no more orders then, and buys and builds nothing. If that person leaves an online match, a computer plays on.

An attack together can fail. Once it has lost a good part of its army and the enemies near the target are clearly stronger (`lostArmy`, `lostFight`), it says that it falls back, saves the rest, and does not go along again for `restAfter` seconds unless asked. The same goes when its army dies at once, to a nuke for example, or when it runs by its own rule. With fewer than `minArmy` soldiers it only comes when asked. Before that, it turned around with six soldiers a few seconds after it had said "Pull back". This is judged where the fight is. The rule under [Retreat with hysteresis](#retreat-with-hysteresis) looks around the middle of the whole army, which new soldiers at home pull away from the front.

**[Measured]** 2026-12-25, `tools/beginner.ts` (a scripted beginner who sends everyone at the nearest enemy bunker whenever the army is full), 2v2v2v2, seeds 1 to 8, up to 25 game minutes. "Only its own plans" is the same partner with `--set AI_PARTNER.joinFrom=9999`; it still helps in fights nearby.

| | | Matches won by 25:00 | Enemy bunkers that fell in the player's attacks | Partner there in these attacks | Partner there when the player's bunkers were attacked |
| --- | --- | --- | --- | --- | --- |
| Easy | Goes along | 7 of 8 | 118 | 197 of 234 | 15 of 15 |
| | Only its own plans | 5 of 8 | 116 | 201 of 286 | 18 of 23 |
| Normal | Goes along | 1 of 8 | 31 | 210 of 272 | 104 of 119 |
| | Only its own plans | 0 of 8 | 15 | 221 of 282 | 91 of 96 |

A script is not a person, and eight matches are few: this says that going along helps and that the partner is nearly always there, not how often a person wins.

The same seeds once more after soldiers learned to move through a crowd of friends (#164, #170): Easy 6 of 8 won, 116 bunkers, partner there in 210 of 244 attacks and 13 of 13 raids; Normal 0 of 8, 36 bunkers, 242 of 310 and 93 of 100. So the partner keeps up as before.

#### A place to defend

"Defend here" means the place and what is around it. As soon as `helpFrom` enemies shoot at soldiers or buildings of the person within `helpRadius` (30 units, a little more than one tile) of the place, the whole army goes there (`AIController.fightNear`). It is back a few seconds after the last enemy is gone (`helpHold`). Its Howitzers stay at the place, because they shoot far enough. It does not go when the fight is farther away, when it would lose, or when it is needed at the place itself, where every enemy counts `placeFirst` times as much.

Until 2026-12-27 it only stood there. The player's soldiers fought 17 to 25 units away, on the same screen, and all died before it did anything, while the same army would have come if nobody had asked it to defend. It also watched when enemies shot at the bunker it stood behind, because idle soldiers only protect buildings of [their own player](balance-testing.md#an-army-that-stands-around). Whoever shoots at a bunker wastes his shots, so there it goes out only when it is `sally` times as strong, and otherwise lets them come.

**[Measured]** 2026-12-27, `npx tsx tools/guard.ts`: staged fights, 30 Troopers of a Normal partner at the place. "Before" is the same with `--set AI_PARTNER.helpRadius=-1`. The player starts with 8 to 25 soldiers against 14 to 32 enemies. 54 fights a row, averages of what is left after 50 seconds:

| The player fights | Partner takes part, before | Now | Player's soldiers left, before | Now | Partner's, before | Now |
| --- | --- | --- | --- | --- | --- | --- |
| 13 units from the place | 69% | 96% | 4.6 | 6.5 | 28.0 | 29.3 |
| 17 | 61% | 100% | 2.6 | 5.4 | 26.3 | 29.3 |
| 21 | 43% | 100% | 1.6 | 4.5 | 27.6 | 28.9 |
| 25 | 20% | 100% | 1.4 | 3.9 | 29.4 | 28.6 |
| 36 | 15% | 15% | 0.9 | 0.9 | 29.7 | 29.7 |

It is back 4 to 7 seconds after the last enemy fell. When 20 enemies shoot at the bunker it stands behind, that one has 93% of its health left instead of 65%, and a bunker one tile away 89% instead of 46%. When a third team attacks the place at the same time, the result is about the same as before. The weak spot is a bunker beside the steam around the center: it cannot count the enemies in there, and against 28 or more it loses more soldiers than one that stays behind the bunker.

In full matches the change is small. `npx tsx tools/beginner.ts --style tips --mode teams --difficulty normal --games 24 --seed 1 --asks defend` (or `guard`), the same 24 matches with the old and the new partner:

| The scripted player asks the partner to | Won, before | Now | First team out, before | Now | End, before | Now | Partner fights while enemies shoot there, before | Now |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| come to bunkers under attack (`defend`) | 16 | 16 | 23.8 min | 24.1 | 35.2 min | 34.9 | 68% of the time | 74% |
| hold the bunker closest to the middle all match (`guard`) | 0 | 0 | 20.7 min | 21.2 | 32.0 min | 31.7 | 45% | 53% |

The times are good to about 1.5 minutes, so match pace did not change. The script mostly asks for help where the enemies already are, and there the old partner fought too. A match in which nobody asks for defense plays out exactly as before, with or without a person. The second row also says that a partner who holds one place all match costs the player the match: it is there in 50% of the player's attacks instead of 84%, and 1 in 10 works instead of 1 in 3.

### Retreat with hysteresis

- **[Spec]** Retreat when local value is below 60% of nearby enemy value. **[Updated 2026-12-25]** The code leaves at 75% on Normal and Hard (`retreatRatio`). The soldiers walk home as fast as the enemy follows, so whoever leaves at 60% has lost most of the army before anyone is safe.
- Re-engage at even odds (`returnRatio`), or when reinforcements bring the army to at least 1.2x its value at the moment of retreat.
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

**[Judgment]** Difficulty changes decision quality and speed, not stats, income or vision, so no level cheats. What each level does is in the table under [How it plays now](#how-it-plays-now), the numbers are in `AI` in `src/config.ts`, and how far apart the levels are is under [Computer strength](matchmaking.md#computer-strength).

If a harder level is ever needed and fair play cannot reach it, add it as a separate, clearly labeled "Brutal" level with an income bonus, rather than making Hard secretly cheat.

## Testing the AI

See [balance-testing.md](balance-testing.md). AI changes need the same before-and-after runs as balance changes, because the AI is the only player in headless tests. A balance problem and an AI problem look the same in the numbers, so change one at a time.
