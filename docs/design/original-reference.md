# The original's numbers and rules

**Decided by Noah, 2026-12-24:** the game should be "as similar to the original sc2 arcade game zone control as possible", and he wants to be asked before any deviation. This doc is the baseline for rules and numbers. Where older docs in this folder say something else, this one wins.

## Source and confidence

Read on 2026-12-24 from the published map file of **Zone Control CE, version 2.255** (listed at [sc2arcade.com](https://sc2arcade.com/map/1/305679/versions), hosted by Blizzard; Noah approved the download). We took numbers and rules only. No art, names, text or code from it is in this repo, and none may be added.

- **[File]** stated in the map file.
- **[Lobby]** set by the published game's lobby presets, on top of the map file.
- **[Base]** the file does not change it, so the value is StarCraft II's own default. We could not read the default data. A second, independent check on 2026-12-24 compared most of these with Liquipedia; the ones without such a source are listed under "Still unconfirmed".
- **[Ours]** our own choice.

CE is the community successor of Zone Control 4. We did not find ZC4's file, so its numbers may differ.

Units: `U` is one distance unit of the original. Its tiles are 10 wide and ours are 25, so `U` = 2.5. All times are game seconds, which run 1.4 times faster than real ones, as in the original (`GAME_SPEED`).

## Map and match

| Rule | Value | Source |
| --- | --- | --- |
| Board | 8 x 8 tiles, no corner tiles, one watchtower in the center | [File] |
| Tile decides the unit: outer, second, third, center | Trooper, Raider, Brute, Sniper | [File] |
| Things that block sight around the center 2 x 2 | A ring units can walk through. We draw it as steam vents. | [File], look is [Ours] |
| Out of the match | When you have no bunkers. Your units vanish. | [File] |
| Time limit | None by default | [File] |
| Modes | 2v2v2v2 is the lobby default and ours. Free for all with four players (the original's 1v1v1v1) is our second choice. It also has 1v1, 2v2, 4v4 and 3v3v3v3, which we do not. | [File] |

## Lobby settings we copy

The map file's own defaults are not what people play: the published game overrides them with presets, read 2026-12-24 from sc2arcade's page data for map 305679 ([Lobby] below). All of its 2v2v2v2 presets agree on these.

| Setting | Published | The file alone says |
| --- | --- | --- |
| Reward | Mineral Shards, our crystals | Zone Control (tiles pay their last holder) |
| Upgrade cap | 30 | 20 |
| Sending minerals | Opens at 8:00 | On from the start |
| Cease fire | Off | 1:00 |

## Teams (2v2v2v2)

| Rule | Value | Source |
| --- | --- | --- |
| Start | Partners start on either side of the same corner, with a full set of their own: bunker, builder, 50 minerals, 1 nuke | [File] |
| Vision | Shared both ways, including sensor towers and the watchtower | [File] |
| Fighting | Partners cannot attack each other. Nukes and explosions still hurt them. | [File], [Base] |
| Giving minerals | To a partner, in steps of 250, once the match clock reaches 8:00 | [File], [Lobby] |
| A player with no bunkers | Is out. Units vanish and the minerals are split between living partners. | [File] |
| Winning | The last team with a bunker wins, both partners together | [File] |
| Last bunkers fall in the same moment | Players go out one at a time, in the order their last bunkers fall, so the team whose bunker falls last wins. There is no draw. | [File], the order inside one tick is [Ours] |
| Shield towers | Also cover a partner's units | [File] |
| Repairs | A builder can repair a partner's finished buildings and Howitzers, and pays for it | [Base] |
| Pings | StarCraft II's own: Alt and a click, or Alt+G, and by dragging attack, defend, on my way, pull back. The button for it is only hidden for spectators. | [File], [Base] |
| Team panel | At the top left, one row per living partner in their color: upgrade levels, Howitzers, builders, nukes, minerals, supply, losses | [File] |
| Shared control | Off until a player turns it on (Ctrl+T, `-c`, or a box at the top right). The team is told. It is control only, not spending. | [File] |
| A partner who does nothing | After 60 seconds without an order the team gets shared control over them, and may buy their upgrades | [File] |
| Rewards | "+N" in the killer's color rises where a bunker, Howitzer, builder, turret or crystal went, for the killer's whole team. A nuke's total is a message to the team. | [File] |
| Lines on the screen | None when a bunker dies, and ours writes none either (Noah, 2026-12-25). To everybody only when a player is out and when trading opens. We did not check what it writes about other buildings; ours writes nothing there. | [File] |
| Killing a partner's unit with a nuke | Pays nothing and is not a kill | [Ours], the file does not settle it |
| Which corner | Random for every team, drawn from the match seed. The tutorial and links with `?autostart` always start the human bottom left. | [File] |
| Colors | Two shades of one hue per team. The original does this in its anonymous mode. | [File] |

## Economy and supply

| Rule | Value | Source |
| --- | --- | --- |
| Start | 50 minerals, 1 nuke | [File] |
| Income | 5 minerals every 3 s, plus bounties and crystals | [File] |
| Crystals | 50, 100 or 200, at random spots, but never in the 2 x 2 tiles at each corner. From 1:30, every 20 s, 50% chance. Richer ones replace the small ones over time. | [File] |
| Supply | 45, +5 per bunker, +5 per depot, +5 per upgraded depot, at most 500 | [File] |
| Spawning | Every bunker makes 1 unit per 2 s, whatever its tier. Extra units in the first 13 s. | [File] |

## Units

| Unit | Health | Damage per shot | Attack every | Range | Speed | Armor | Bounty |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Trooper | 200 | 30 | 0.86 s | 4.6 U | 2 U | 0 | 5 |
| Raider | 250 | 14 x 2, +7 each vs light | 1.1 s [Base] | 4.3 U | 2.5 U | 0 | 10 |
| Raider vs buildings | | 125 charge | 1.95 s | | | | |
| Brute | 300 | 50, +25 vs armored | 1.5 s [Base] | 4.8 U | 1.75 U | 5 | 10 |
| Sniper | 325 | 50, +10 vs armored, +10 vs light [Base] | 1.5 s [Base] | 5.2 U | 2.25 U | 0 | 15 |
| Builder | 225 | none | | | 2.81 U [Base] | 0 | 35 |
| Howitzer, mobile | 25,000 | 420 | 1.25 s | 8 U | 2 U | 0 | 750 |
| Howitzer, deployed | 25,000 | 280, +4,220 vs buildings and Howitzers | 3 s [Base] | 4.5 U to 13 U (13 is [Base]) | 0 | 0 | 750 |

Everything without a tag is [File]. The Trooper's attack time is [Base], with a public source. Infantry weapons also raise the Raider's charge. The Howitzer takes 4 s to deploy and 3.5 s to pack up [Base]; the map uses a campaign tank that may differ. Sight ranges are mostly [Base]. Armor removes a flat amount from every shot. There is no counter table: counters come from the "vs light" and "vs armored" bonuses.

Elite versions, from elite bunkers [File]: Trooper 270 health, 35 damage. Raider 325, 16 (+10). Brute 375, 55 (+30), 8 armor. Sniper 400, 60 (+15 vs light and armored). Each pays 5 more.

A dead builder comes back free after 5 s [File].

## Buildings

| Building | Minerals | Health | Build time | Notes | Source |
| --- | --- | --- | --- | --- | --- |
| Bunker | 1,000 | 50,000 | 60 s | One per tile. Bounty 500. Units inside shoot out. Holds 4 [Base]. | [File] |
| Elite bunker | +1,500 | 55,000, 5 armor | 30 s | Needs 2 bunkers, see the expert switch. Makes elite units. | [File] |
| Retired bunker | 550 | | 3 s | Stops making units, gives 5 more supply. Undo costs 500. | [File] |
| Supply depot | 350, upgrade 450 | 20,000 | 20 s | Needs 2 bunkers, see the expert switch | [File] |
| Sensor tower | 125 | 10,000 | 15 s | Shows units through fog | [File] |
| Shield tower | 125 | 10,000 | 15 s | Every shot at soldiers and other units within 10.5 U does 6 less. Buildings are not covered [Base]. | [File] |
| Sentry turret | 225 | 7,000 | none | 50 damage every 0.25 s, range 6.5 U, lasts 60 s. Counts as infantry for armor. The range upgrade does not help it. | [File] |
| Howitzer | 1,500 | 25,000 | 90 s | Needs an elite bunker. One, plus one per upgraded depot. | [File] |
| Extra builder | 3,000 | | | Needs an elite bunker | [File] |

Repairing from nothing takes 100 s for a bunker, 110 for an elite one, 40 for a depot, 20 for a sensor or shield tower and 70 for a Howitzer [File]. It costs a quarter of the price [Base]. A turret takes 20 s [Ours].

An owner can blow up a building only at full health and with nobody inside, so nobody can deny the bounty for a bunker that is about to fall [File].

Research needs a living soldier of its kind. Howitzer research also counts one under construction [File].

## The expert switch

A free switch in the upgrades, once per player and match, and for good [File]. Noah approved it on 2026-12-25.

- Until it is on, depots and elite bunkers need 2 bunkers, and the tile diagonal to a player's own corner is kept free for a Howitzer (turrets may stand there too). In the original the blocked area covers most of that tile and slivers of its neighbors. We block exactly the tile [Ours].
- It starts on for players with 5 or more matches behind them. We count the matches saved in the player's browser [Ours].
- From 15:00 on, every 5 minutes, it is turned on for each team with fewer than 2 bunkers per player. The original's script never resets its count between teams, so it helps later teams less often. That looks like a bug, and ours counts every team by itself [Ours].

## Nuke

3,500 minerals each, and everyone starts with one. A bought one takes 60 s to get ready, and a player can hold only one [Base]. Nukes ignore armor [Base]. It lands the moment it is ordered. 5,000 damage, 7,500 to buildings (15% of a bunker), friend and foe alike. [File] The builder has to be within 12 U, and the blast is 8 U wide in every direction, weaker further out. [Base]

## Upgrades

All infantry share them. Levels cost 25 for the first and 25 more for each next one, up to level 30 (speed 20). [File]

| Upgrade | Per level | | Research | Minerals | Effect |
| --- | --- | --- | --- | --- | --- |
| Infantry armor | -1 damage per shot taken | | Stim | 750 | 70 health for 30% faster moving and shooting, 8 s |
| Infantry weapons | +1 damage per shot | | Combat shield | 300 | +20 Trooper health |
| Infantry range | +0.08 U | | Nitro packs | 250 | Raiders 30% faster |
| Infantry healing | +1.67 health per second | | Concussive rounds | 200 | Brute shots slow to 60% for 1.8 s |
| Infantry speed | +0.1 U | | Turret batteries | 350 | Turrets last 2 minutes longer |
| Building armor | -1 damage per shot taken | | Big shells | 2,000 | Deployed blasts 80% wider |
| Building repair | +35 health per second | | Bunker breaker shells | 2,000 | +1,000 deployed damage to buildings |
| Bunker capacity | +1 unit inside | | | | |

## Scoreboard

| Rule | Value | Source |
| --- | --- | --- |
| What it shows | One number per player. Nothing about bunkers, kills or armies. | [File], and videos of ZC4 and CE |
| Score | Bounties of all units and buildings killed, plus crystals picked up, since the start. The income everyone gets and minerals from a partner do not count, and spending does not lower it. | [File] |
| Who sees it | Everyone sees every player, also those hidden in the fog | [File] |
| Order | Best first. Players and teams that are out go last and turn gray. | [File] |
| Teams | A line per team with its corner and total, its players below. The total leaves out a partner who is out. | [File] |
| Look | Colored text straight on the battlefield, without a panel (CE). ZC4 had a small framed box with a button to minimize it. | Videos |
| Button | CE's steps through teams, players only and hidden, and remembers the choice. Ours minimizes it, as Noah asked, and remembers that too. | [File], [Ours] |

Seen in [a ZC4 guide](https://www.youtube.com/watch?v=qPINjiugyIA) (from 4:00) and [a CE match](https://www.youtube.com/watch?v=7h7LJMiAR_k) (from 58:00).

## Orders

[File] for the rally rules; the rest is how every StarCraft II army works [Base].

- Each bunker has its own rally point, with up to 5 stops (hold Shift). New units attack-move along them.
- A stop can be a unit instead of a place: new soldiers then get a plain Move onto it [File], so they follow it and do not fight, like everybody on a Move [Base]. If it is dead before they are made, they attack-move to where it stood when the rally was set [File]. If it falls while they are on the way, they [still walk to where it was](https://news.blizzard.com/en-us/article/4488317/game-guide-buildings) [Base]. Our guesses: with another stop after it they go on once they reach it, a leader who goes into a bunker counts as gone, and only units of the own team can lead. Code: `World.follow`.
- With Shift, orders wait for the ones before them: moves, attacks, patrols, buildings, repairs [Base]. Which ones, and what we could not find out: [controls.md](controls.md#planning-ahead-with-shift).
- Move (M), Stop, Hold, Patrol (P), Attack (A), Rally (Y), Stim, Load and Unload. P pauses only when no soldiers are selected; Esc always pauses.
- Tab steps through the kinds of units in a mixed selection. With nothing to step through, it shows or hides the scoreboard, which is [Ours]. Holding it always shows the scoreboard.
- A click on an enemy's soldier shows its numbers and upgrades [Base], from [what players say](https://gamefaqs.gamespot.com/boards/939643-starcraft-ii-wings-of-liberty/63312830). That the own selection stays meanwhile, and the line that compares strength, are [Ours]: [controls.md](controls.md#looking-at-somebody-elses).
- A group walks straight, closes up into a ball and stops around the point it was sent to [Base]. Details and sources: [movement.md](movement.md).
- Rifles, pistols, sniper rifles, sentry turrets and Howitzers hit the moment they fire. A Brute's round flies, so it can arrive at somebody who is already dead [Base]. The file changes range and rhythm of these weapons, not how the damage arrives. In StarCraft II, [Marauder rounds fly and can miss that way](https://liquipedia.net/starcraft2/Marauder) and stand on the [list of attacks that a Point Defense Drone shoots down](https://liquipedia.net/starcraft2/Spells); Marines, Reapers, Ghosts, Auto-Turrets and Siege Tanks do not. That a Raider's charge flies is our guess.
- Guns that are ready in the same moment go off in a random order, so nobody's soldiers always shoot first [Ours].

## Choosing targets

What gets shot when nobody gives an attack order. The map file changes none of this, so StarCraft II's own rules apply [Base]: [Automatic Targeting](https://liquipedia.net/starcraft2/Automatic_Targeting), and Blizzard's [guide to Stop, Hold and Patrol](https://news.blizzard.com/en-us/starcraft2/4552956/game-guide-basic-unit-controls). Code: `src/sim/targeting.ts`.

- **Who looks for targets:** soldiers that stand idle, hold, patrol or attack-move, soldiers in bunkers, sentry turrets and Howitzers. Soldiers on a plain Move do not.
- **How far:** 5 U, or the weapon's range plus 0.5 U if that is more, from edge to edge like weapon ranges. Whoever cannot or may not move (Hold, bunkers, turrets, deployed Howitzers) looks as far as the weapon shoots.
- **What first:**
  1. Everything that can shoot back: soldiers, Howitzers, sentry turrets and bunkers with soldiers inside. A Builder that repairs a Howitzer, a turret or a manned bunker counts as one of them.
  2. Builders.
  3. Empty bunkers.
  4. All other buildings.

  Among equals, the nearest.
- **How long:** until the target dies, leaves weapon range or goes out of sight, or something higher on the list comes into range. A closer enemy of the same kind is no reason to change.
- **Joining in:** soldiers that stand idle or attack-move join the fight of a soldier next to them, also when the enemy is still out of their own sight, and look farther for a second after being hit. Soldiers on Hold do not. An idle army passes the word on to its last row, and everybody goes for the enemy closest to them. It sends no more than the fight needs (`COMBAT.helpOdds`, three for every enemy soldier, but everybody for a building or a Howitzer), and nobody who would have to turn back before getting there. The shells of a Howitzer land too far away to run after them, so soldiers stay next to it. That StarCraft II's units help each other is how we know the game. The details and distances (`COMBAT.helpRadius`, `COMBAT.alertSight`) are our guess: the file does not hold them, and we found no source.
- **At its own building or Howitzer** [Ours, Noah said yes on 2026-12-25]: a soldier that stands idle within 5 U of a building of its player goes after whoever shoots at it, also from the far side where it sees nobody, and walks back afterwards (`COMBAT.raidSight`). A Howitzer is defended the same way, but only against those who come close to it (`COMBAT.gunRaidSight`), not against another Howitzer far away. Nobody runs at a sentry turret that shoots the building: it burns out by itself, and in a test 20 Troopers who did all died. The same limits as for joining in apply: no more go than the fight needs, and nobody who would have to turn back. The file says nothing about this, and we found no source for what StarCraft II's units do.
- **Going back:** a soldier that stands idle goes after an enemy, and afterwards walks back to the spot where it stood. It gives up 12 U away from there, and then looks for nobody until it is within 6 U of it again. That idle units give up at some distance, return, and first ignore everybody is StarCraft II's rule ([Acquire Leash Radius and Acquire Leash Reset Radius](https://sc2mapster.wiki.gg/wiki/Data/Units)) [Base]. That they also return after a kill is how we know the game, without a source. Both distances (`COMBAT.idleLeash`, `COMBAT.leashReset`) are our guess. Soldiers with an order stay where it took them.
- An attack order on one enemy overrides all of this until that enemy is dead. Ours also follow it where nobody on their side sees it; whether StarCraft II's units do is unconfirmed.

## Seen in videos

Watched on 2026-12-25, because a map file does not show how people play: [some fundamentals](https://www.youtube.com/watch?v=jP51EECA3bc), a [crash course](https://www.youtube.com/watch?v=zrYnPRD3JMo) and a [replay with a coach](https://www.youtube.com/watch?v=nyl675EXX1c) of CE, and stills of [End Game](https://www.youtube.com/watch?v=XOT25NPZpNQ), a newer map with rules of its own that people played in March 2026.

- **Replays** with the fog off, a timeline and a table of all upgrades are how players learn and teach. Ours: [replays.md](replays.md).
- **Kills and a rank of every soldier**, and the kills of a bunker, stand in StarCraft II's selection panel ("Kills: 0, Rank: Recruit"). Ours too since 2026-12-25. Five kills make a rank, up to twenty ([Unit rank](https://starcraft.fandom.com/wiki/Unit_rank)), and the file changes nothing about it. The kills of a nuke count for the Builder who called it [File]. Our guesses, because we could not check them: buildings count as kills, friends do not, and a shot from inside a bunker counts for the soldier and for the bunker.
- The player's own upgrade levels, and the partner's, are always on the screen at top left. Ours are on key 4.
- V writes the upgrade levels of selected soldiers over them, to compare with an enemy. Ours says it in the selection panel when you click an enemy.
- "Upgrade complete" appears at the left whenever a level is done. In the file every level is done the moment it is paid, with StarCraft II's own alert [File, Base]. Ours names the upgrade and its level, and says nothing while the upgrades are open.
- Names carry a rating, such as "(994)".

## Where we still differ

Do not add to this list without Noah's OK.

**Missing from ours**
- Rallying onto a building. In the file new soldiers get the same Move onto it; ours attack-move to that spot.
- Following somebody with soldiers that are already there. In StarCraft II a right-click on a friend does that [Base]; ours go to the spot.
- Separate upgrade buildings. Ours are all on key 4.

**Different in ours**
- The depot's footprint is a square, and the Howitzer's size follows our model.
- A turret still blocks the small spot it stands on; in the original it has no footprint. Turrets and shield towers are drawn larger than the ground they take.
- Shared control is switched in the Esc menu or by typing `-c`. In a browser Ctrl+T opens a new tab, which a page cannot prevent. It is only there for a partner who is a person, so only online.
- A partner who does nothing hands over later but completely: after two minutes without touching anything, at any time in the match, the other one commands both armies and all minerals (Noah's choice for players who leave, [online.md](online.md)).
- Somebody whose own bunkers are gone may take over the army of a computer partner, with its bunkers and minerals (Noah, 2026-12-25). In the original a player without bunkers is out for good, but it has no computer partners, and a partner who is a person keeps their army in ours too.
- The board with the orders is only as high as the orders need, so an army's five stand on the lower edge of the screen. The original's always has three rows. Noah chose this (2026-12-26).
- The first bunkers of all enemies are on the map from the start, dim like everything out of sight. Noah chose this (2026-12-26). We could not find out what the original shows there.
- The team panel is one slim line that is only there while the partner does something the player should know, because Noah wants an interface that stays out of sight until it is needed (2026-12-25). The original's list is on the mouse. Saying in words what the partner is doing is [Ours]; he has been told and can veto it.

**Still unconfirmed**
- Nuke damage in its outer rings, how far soldiers notice each other's fights, the attack times of the elite Brute and elite Raider, a building site's starting health, and whether the sensor tower's range is 22 or 30.
- What exactly StarCraft II's shared control lets a partner do. Ours: everything an army does (move, attack, patrol, stop, Surge, deploy, bunkers and rally points) and walking with the Builder. Not building, buying, retiring or blowing up, and not the nuke.
- Names, look, sounds and texts are our own, on purpose. In the game, players see Supply Cache for the supply depot, Surge for stim, Trooper HP for combat shield, Boosters for nitro packs and Slow for concussive rounds.

**Only in ours**
- A reward number over every soldier you kill. The original's script shows one only for bunkers, tanks, builders and turrets [File]. For soldiers the file asks for none; we could not check whether StarCraft II adds one by itself.
- Two nuke and Howitzer cues: a ring at the nuke's blast edge, and a faint arc from a deployed Howitzer to where it hit. The file adds neither and leaves both looks to StarCraft II's own art [Base], which we could not read. Noah chose to keep both (2026-12-24).
- Computer opponents with three difficulties. On Easy they leave the player alone for the first 10 minutes.
- The replay's timeline marks, its camera that follows the fights, and its button to the next big moment. StarCraft II's own replays have a timeline, speeds, player views and tables.
- The tutorial, the tips (can be turned off), and the cards that explain what the mouse rests on.
- Idle soldiers defend the building they stand next to, see "Choosing targets". Noah chose this (2026-12-25).
