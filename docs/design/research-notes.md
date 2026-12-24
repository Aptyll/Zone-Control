# Research notes and sources

> **2026-12-24:** the published map file of Zone Control CE 2.255 has since been read. Where a number below, taken from videos, disagrees with [original-reference.md](original-reference.md), the reference is right. For example, a second bunker costs 1,000, not about 250.

What we know about the original Zone Control mods, and every source the design guide cites. Tags are explained in [../DESIGN.md](../DESIGN.md).

## The original Zone Control mods

Zone Control is a long-running custom map genre, from the original StarCraft through several StarCraft II versions. Noah's spec is inspired by Zone Control 4. Its community successor is **Zone Control CE**, run by the same league group.

### Noah's research brief on Zone Control 4 and CE (2026-11-28, in progress)

Noah's brief, kept with its own confidence tags. **[H]** stated directly in a source. **[M]** one source or one game. **[L]** Noah's inference. Noah notes this is partial; more research on match arc, map details, and community opinion was still running.

Sources Noah used:
1. YouTube, "(Starcraft 2) - Zone Control 4 Tutorial - Beginner's Guide!" by McMonroe22, watch?v=qPINjiugyIA (auto-captions, some lines missed).
2. YouTube, "StarCraft 2: Zone Control 4: Basic All Marine Build" by Zone Control Leagues Official, watch?v=63LyMphBnkk (one narrated public game).
3. sc2arcade.com/map/1/305679 (Zone Control CE listing and patch notes).

**Core loop**
- Bunkers spawn infantry automatically and for free. [H]
- Minerals come from killing enemy units and structures. [H]
- Minerals buy bunkers, upgrades, structures, and nukes. [H]
- Win by destroying all enemy bunkers. [H]

**Format**
- Team game, up to 12 players: 2v2v2v2, 3v3v3v3, 4v4, or 1v1. Allies spawn at cross positions. [H] (D1)
- Public games often have players leave mid-match. [M]
- Host options: 60/75/90 minute cap, 1 to 3 minute opening cease fire, resource trading, fog of war toggle, AI fill, extra starting bunker in small games. [H]

**Map**
- Square map of four nested rings; the ring decides what a bunker spawns: outer Marines, then Reapers, then Marauders, center Ghosts. [H]
- Counter chain: Ghost > Marauder > Reaper > Marine. [H]
- Crystals: blue 50, red 100, purple 250. [H]
- Center watchtower gives vision to whoever has a unit at it. [H]
- Bunker placement rules, walls, chokepoints: unknown.

**Controls**
- Hotkeys 1 army, 2 bunker, 3 SCV, 4 upgrades menu, auto-assigned. [H]
- A bunker's only action is setting a rally point. Rallying to the fight gives automatic reinforcement. [H]
- Minimap click jumps the camera. [H]

**Builder (SCV)**
- Repairs anything it can build. [H]
- Builds bunker, tank, SCV, supply depot, sensor tower (reveals enemies in fog), shield tower (armor buff), sentry turrets. [H] (Sentry turrets are not in our spec: D15.)
- Killing an enemy SCV pays 35 minerals, so sniping builders matters. [M] (D10)

**Nuke**
- 7,500 damage at the epicenter with falloff. Hits everything including your own units. Kills still pay minerals. [H]
- Costs 3,500 minerals in CE (reduced in a 2019 patch) and also has a cooldown. [H for cost, M for cooldown] (D3)

**Economy**
- Marine kill pays 5 minerals. [M] (Spec says 2: D17.)
- Supply starts at 50. Each bunker adds 5 supply plus its own production. Depots add supply. [H]
- Mercenary bunkers or upgrades make units stronger but add no supply or production. [H] (D14)

**Upgrades**
- Many levels. CE defaults to a cap of 30; host can set 20 to 99. [H] (D5)
- Types seen: weapons, armor, health, health regeneration, movement speed, bunker capacity. [M] (D16)
- One-time research: stim (Marine, Marauder), combat shields (Marine health), nitro packs (Reaper speed), a Marauder slow, tank siege mode, tank splash, sentry turret duration 60 s to 120 s. [H]

**How one strong player plays** (all [M], one game, all-Marine build)
- Opens with upgrades, not a bunker: five types to 5/5/3/2/2.
- Second bunker at about 6 minutes.
- Then combat shields, upgrades to 7/7/4/4/4, stim.
- Mercenary upgrade, then more bunkers around 15 minutes.
- Prefers maxing upgrades over a fourth bunker: "they can kill bunkers but they can't kill your upgrades."
- Buys speed and regeneration early. Fights by poking and retreating, and only commits to fights that are clearly winnable.
- Treats fights as mineral trades.
- In team games, the weaker player avoids feeding kills and lets the stronger ally fight.
- Turrets have high health and are used to distract and to help kill.
- Regretted not building a shield tower earlier.
- That match lasted about 22 minutes and was called an easy game.

**Balance signals from CE patch notes** [H for the notes, L for the reading]
- Tank damage vs structures cut from 5,500 to 4,500, and upgraded tank splash area cut 20%. A "Tankless Control" variant exists. Reading: tanks are strong and somewhat contentious. (D11)
- Marauder slow nerfed. Reading: slows are frustrating.
- Bunkers can be retired; it takes several seconds and can be cancelled. (D6)
- AFK players are kicked after 2 minutes.

**Corrections to earlier assumptions** (Noah's)
- Not a 4-player free for all. Teams are the standard mode.
- The nuke is a purchase, not just a cooldown ability.
- Matches are longer than 15 to 25 minutes. Expect 20 to 60 plus.
- Upgrades are the main mineral sink and often beat new bunkers.
- Early expansion is slow: one bunker for the first 5 to 6 minutes.

**Still unknown**
- Typical match length and arc in competitive play.
- Whether players go center or outward for bunkers 2 and 3.
- Bunker placement rules, spacing, walls, chokepoints.
- Crystal count and respawn timing.
- Army sizes mid and late game.
- Bunker price, upgrade prices, spawn rates, unit stats.
- Comeback rules and what happens to units on elimination.
- What new players find confusing and what players want changed.

**Noah's design implications for a recreation** [L]
- The core tension is upgrades versus production, with kills as the only income. Preserve that before adding anything else.
- Hit and run play needs retreat to be viable: regeneration, speed upgrades, and bunkers as safe rally anchors.
- Team play shapes pacing. A solo-vs-AI version should still use allies.
- Keep all numbers in config. Most real values are still unknown.

Also from Noah's earlier summary: a screenshot at 1:48 game time in source 2 shows about 30 Marines on the field; Reddit searches found nothing relevant; zcleagues.com was unreachable; no tournament footage reviewed yet.


### Noah's third brief: observed matches (2026-11-28)

Kept with Noah's confidence levels (high, medium, low). Method: about 5 sampled frames per match from 3 YouTube gameplay videos, plus auto-captions of 1 tutorial; no audio heard. Low-confidence items are inference. The in-game clock runs about 1.4x faster than video time; times are in-game clock.

Sources: **A** "Zone Control IV - (StarCraft2 Arcade)" by RhinoWrecks (35:22, full 8-player match). **B** "StarCraft 2: Zone Control 4: playing alone ..." by Zone Control Leagues Official (31:56, full match). **C** "StarCraft 2: Zone Control 4: THE TEN COMMANDMENTS" by Zone Control Leagues Official (22:58). **T** "(Starcraft 2) - Zone Control 4 Tutorial - Beginner's Guide!" by McMonroe22 (9:16).

**Confirmed rules from T (high)**
- Four nested rings decide the unit; counter chain Ghost > Marauder > Reaper > Marine; bunkers spawn free units; rally by right-clicking map or minimap.
- Supply 50 with the starting bunker, +5 per extra bunker; each extra bunker also adds production. Mercenary bunker: slightly better units, no extra supply or production.
- **Bunker HP shown as 50,000** (spec: 5,000; see D18).
- One SCV per player: nuke, repair, build bunkers, depots, sensor towers, shield towers, siege tanks, and drop temporary sentry turrets.
- **Nuke: 7,500 damage to structures at the epicenter, less toward the edge.** Kills all units in the area including your own. Kills pay minerals.
- Shield tower raises armor of friendly units inside its dome. Sensor tower shows enemy armies in range on the minimap without vision. Center watchtower grants vision only.
- Crystals: blue 50, red 100, purple 250.
- Upgrades: weapons, armor, range, regeneration, move speed, building armor, building regen, bunker capacity; stim, combat shields, nitro packs, concussive shells, plus tank and sentry turret upgrades.
- Hotkeys auto-assigned: 1 army, 2 bunkers, 3 SCV, 4 upgrades.

**Observed data** (supply used / cap, army unit count)

| Match | Samples |
| --- | --- |
| A | 2:42 = 39/50, 36 units; 10:03 = 42/50, 38; 20:13 = 60/60, 53; 40:32 = 80/80, 65; 48:36 = 48/85, 31 (losing a fight) |
| B | 1:23 = 34/50, 34; 9:43 = 37/50, 31; 18:38 = 60/60, 55; 39:21 = 105/105, 93; 42:41 = 104/105, 104 |
| C | 16:30 = 39/55; 25:47 = 60/60; 31:55 = 75/75, about 75 units |

Match length: A ended near 49:00, B near 43:00.

**Answers to Noah's seven questions**
1. Bunker placement: free placement anywhere on a ring's squares, not fixed spots (medium). Usually one bunker centered per tile; two nearly touching seen once. Minimum spacing not found.
2. Map: open grid of square tiles separated by thin grooves units walk across. No chokepoints seen (medium). A row of crystal pillars borders the inner area; whether it blocks pathing is unknown (low). Fights happen on top of bunkers: early at the Marine/Reaper ring boundary, later in the inner rings near the center.
3. Crystals: values confirmed (high). Count and respawn time not found. No fight clearly over a crystal (low).
4. Watchtower: modest in practice; vision only, and by mid game overlapping sensor towers cover most of the map (low).
5. Army size: 30 to 40 early, about 55 at 20:00, 65 to 105 at 40:00 and later (high for these matches, medium as a norm).
6. Supply cap binds. Players sat at or near cap 50 through 10:00, exactly maxed at 60/60 near 20:00 and again near 40:00 (high). Depots appear late: one player reached cap 105 with about 5 bunkers (medium). Supply per depot not found.
7. Sensor towers common from about 10:00; an expert treats building them promptly as a rule (medium). Shield towers in 2 of 3 matches (medium). Tanks never confirmed on screen, but commentary mentions a "tank spot" (frequency not found).

**Still open:** crystal count, locations, respawn timer; minimum bunker spacing; whether the pillar row blocks movement; depot supply and cost; tank frequency and the "tank spot".

**What this changes in the guide [Judgment]**
- **Nuke vs bunker:** in the original a nuke does at most 7,500 to a 50,000 hp bunker, which is 15%. A nuke is an anti-army and pressure tool there, never a bunker deleter. With the spec's 5,000 hp bunker the same nuke is 150%. This strengthens D4; the guide now recommends a 0.15 structure multiplier to keep the original ratio.
- **Bunker HP and match length:** 50,000 hp bunkers fit 43 to 49 minute matches. The spec's 5,000 fits its 15 to 25 minute target. Bunker HP is the main dial for match length (D2, D18).
- **Expansion is slow:** caps of 50 at 10:00 and 60 at 20:00 mean about one bunker at 10 minutes and three at 20 minutes. The guide's targets were faster; they are annotated, not changed, until Noah picks a match length.
- **Army sizes are far below the 200 cap:** 30 to 105 units per player in these matches. The 800-unit performance target is a ceiling, not a typical fight.
- **Note on the data:** in matches A and B, samples between 2:42 and 10:03 show 37 to 42 of 50 supply, so "at cap" there means near cap with losses being replaced.


### Noah's fourth brief: two casted pro matches (2026-11-28)

Kept with Noah's confidence labels. Low-confidence items are not facts.

Source: two casted 2v2v2v2 pro matches, "Zone Control Leagues Official" YouTube channel, both played 5/16/20, studied through full auto-captions plus 13 spot-check frames. Captions are garbled in places. Same night and overlapping players, so this may be one group's meta. **G1** "Pro League 5/16/20 - Game 1" (45:49; in-game clock = video time minus about 4:45). **G3** "Pro League - 5/16/20 - Game 3" (30:22; in-game clock = video minus about 0:50). Timestamps are video time.

**Observed mechanics** (from frames and captions; individual items not confidence-tagged by Noah, so treat single sightings as medium at best)
- Bunker types seen: marine, reaper, marauder, **tank**. Tanks cost about 1,500 (G1 16:51). (Spec: Howitzer built by the builder for 200; D22.)
- A second bunker appears to cost 250 (G1 10:33). Early upgrades cost 50 per level (G1 10:51).
- Five upgrade tracks: armor, damage, range, regen, speed (G1 18:48). Tanks can get splash late (G1 34:35).
- Support structures: shield tower, sensor tower, turret, supply depots (regular and upgraded).
- The nuke is delivered by an SCV. Each team appeared to have two nukes. Nuke cost of 3,500 was not confirmed in these videos.
- 75-minute time limit on screen (G3 1:05).
- Resource trading between teammates opens at about 6:00 (on-screen, G3 6:43) or 8:00 (casters, G1 12:31). Unresolved.
- Square grid with a center square; teams start in corners. "Cross" or "diagonal" is the opposite team; "lane" is the adjacent opponent you face.
- "Merc" is a marine option the casters mention often; meaning not confirmed.

**1. Match length and phases** (medium; first 2 minutes low to medium)
- Typical 25 to 40 minutes; long games exceed an hour. G3 effectively over at about 24 min, G1 at about 37. Another game that night ran 1:21:01 of video.
- First 2 min (frames only): one bunker each, infantry streams to the edges of the center square and skirmishes nonstop, money goes into cheap upgrades.
- Middle (about 5 to 20 min): second bunkers, trading opens, first tanks at about 10 to 12 min, nukes get traded, first team dies.
- End: survivors gang up 4v2, then a final 2v2 decided by tank count and range.

**2. Second and third bunkers** (timing medium; placement low to medium)
- Second bunker about 5 to 6 min; third about 9 to 10; strong players have about 5 bunkers plus depots by 20 min.
- A second bunker at clock 4:40 was called premature and punished. Rule cited from a player guide: have more than 40 supply, or more than your lane opponent, before expanding.
- Placement: outward in your own lane, behind or beside what you hold, not in the center. The center is held with army, later shield towers and tanks. Controlling mid with army is the meta; giving up mid for the side is "a pretty lost cause".

**3. What decides a match** (medium to high)
- Usual turning point: a tank push that fails without a trade, or the first elimination, which triggers a 4v2.
- Signs of losing: no nukes left, fewer tanks, being outranged.
- G1 23:16: a team lost three tanks to one nuke after its SCV was sniped, with no shield tower or turret nearby; this swung the game.
- G1 35:47: a team trusted the scoreboard and ran into 7 hidden tanks.
- Being far ahead on score draws everyone onto you. Winner's advice: stay close in score and pull ahead late.
- Do not be the first team to die; players plan around that.

**4. Strongest unit and counters** (tanks decide: high; counters: medium)
- Siege tanks. Both games were won by the side with more tanks and more range ("14 range, game might just be over").
- Counters: focus-fire or reaper-snipe the tank before it sieges; nuke the push; catch tanks away from shield towers and turrets; out-upgrade range (18 range vs 7 called "range cheesing").
- Heavily armored marauders blunt reapers.

**5. Nuke use and dodging** (medium)
- Strong players save nukes for tank fights: break a tank push, open their own push, or counter-nuke right after the enemy's lands. They do not nuke early. Nukes tend to get traded off.
- Defense: kill the SCV carrying it before it arrives; turrets, shield towers, a sensor tower for warning, pulling tanks back, stacking armor.

**6. Upgrades** (pattern medium; exact order low)
- First 3 to 4 min: speed first (to about 5) plus a few points of armor, damage, regen. Example at clock about 3:24: armor 3, damage 2, range 0, regen 3, speed 5.
- By about 14 min: roughly even, about 10 each; best player 10/10/10/7/5.
- From about 20 min: range race into the high teens and twenties (18, 21, 23), plus tank splash.
- Early on, upgrades beat a bunker. Sitting at 1/1/1 with banked minerals was called "a really, really bad build". Expand once stronger than your lane.
- Counterexample: one player won G1 with low upgrades by banking tanks; casters called it "easily countered".
- Optimal order: not found.

**Gaps:** opening 2 minutes not narrated; nuke cost not confirmed; tower and later upgrade costs unknown; "merc" unconfirmed; trading open time conflicting; no 3v3v3v3 or 4v4 games studied.

**What this changes in the guide [Judgment]**
- **Tanks are the late-game decider in the original.** In our spec the Howitzer is a 200-mineral builder purchase, which is far cheaper relative to bunkers (300) than the original's roughly 1,500 vs 250. That makes Howitzer spam a real risk (D11, D22).
- **Range upgrades without a cap break readability.** 23 range vs 7 means fights resolve off-screen. Our spec has no range track; if one is added (D16), cap it.
- **The nuke has a counterplay loop**: it travels with the builder, which can be sniped. That supports the spec's builder-delivered nuke and the 35-mineral builder bounty (D10), and argues for making the builder visible and killable.
- **Natural anti-snowball:** the visible leader gets ganged up on. In FFA vs AI that only works if the AI reacts to the leader, which the guide had not proposed. See ai.md.
- **Expansion direction:** strong players expand outward in their lane and hold the center with army. The spec AI rule ("innermost ring it can hold") differs (D23).


### From the mod listings (fetched for this guide)

- **Zone Control CE** (sc2arcade.com, v2.255, updated 2021-12-01): "Bunkers Spawn Infantry", "Kill Enemy Armies and Bases for Income", "Buy Upgrades and Bunkers", "Destroy All Enemy Bunkers". Claims "Games progress much faster" than ZC4 and "Balanced spawn locations". Nuke caption: "Drop Nukes to protect expansions or gain a boost of minerals!" Lobby option "Map Control Reward: Mineral Shards / Tower Control / Zone Control" (D12). Rated 3.2 of 5 from 65 reviews.
- **Zone Control 2** (sc2arcade.com, 2010 to 2012): "Each different color Zone creates a different type of unit." Center square has line-of-sight blockers and a watchtower. Control groups: army on 1, bunkers on 2, builder on 3, upgrades on 4 and 5, the same scheme as our spec. Bunkers could be upgraded to stronger "Mercenary" units "when you start running out of space to build New Bunkers". Weapons and armor capped at 15. New units auto-join control group 1. Rated 3.6 of 5 from 61 reviews.
- **Zone Control Ultra** (CurseForge, 2012): map of 60, 32, or 12 zones; a bunker in a zone's middle means you own the zone; killing marines pays minerals; a player who loses all bunkers gets 250 minerals to rebuild (a comeback mechanic); weapons and armor to level 100. Easy, Medium, and Hard AI.
- **Zone Control Classic Edition** (CurseForge, 2010): up to four players; a new bunker-placing unit is granted automatically every time you reach 250 minerals.

Takeaways for us **[Judgment]**: the core loop is stable across every version (zones, free spawns from bunkers, minerals from kills, upgrades, destroy bunkers). Control groups 1 to 3 are a genre convention worth keeping. Ultra's "250 minerals to rebuild" and ZC2's "Mercs when out of space" are both ideas the community tried for comeback and late-game depth.

Gaps: the TeamLiquid forum threads on Zone Control Ultra and Zone Control ZC could not be fetched, and review texts were not visible. So we have little direct evidence about player complaints (snowballing, stalemates).

## Sources

Fetched and read for this guide on 2026-11-28 unless noted.

### Zone Control
- Zone Control CE, sc2arcade.com: https://sc2arcade.com/map/1/305679/ (also Noah's source)
- Zone Control 2, sc2arcade.com: https://sc2arcade.com/map/1/1161/
- Zone Control Ultra, CurseForge: https://www.curseforge.com/sc2/maps/zone-control-ultra
- Zone Control Classic Edition, CurseForge: https://www.curseforge.com/sc2/maps/zone-control-classic-edition
- McMonroe22, "(Starcraft 2) - Zone Control 4 Tutorial - Beginner's Guide!", YouTube: https://www.youtube.com/watch?v=qPINjiugyIA (reviewed by Noah, not re-checked here)
- RhinoWrecks, "Zone Control IV - (StarCraft2 Arcade)", YouTube (Noah's source A; reviewed by Noah)
- Zone Control Leagues Official, "StarCraft 2: Zone Control 4: playing alone ..." and "THE TEN COMMANDMENTS", YouTube (Noah's sources B and C; reviewed by Noah)
- Zone Control Leagues Official, "Pro League 5/16/20 - Game 1" and "Pro League - 5/16/20 - Game 3", YouTube (Noah's sources G1 and G3; reviewed by Noah)
- Zone Control Leagues Official, "StarCraft 2: Zone Control 4: Basic All Marine Build", YouTube: https://www.youtube.com/watch?v=63LyMphBnkk (reviewed by Noah, not re-checked here)

### Balance, snowball, comeback
- Lanchester's laws, Wikipedia: https://en.wikipedia.org/wiki/Lanchester%27s_laws
- Callum McCole, "Anti-Snowball Design", Wayward Strategy (2020): https://waywardstrategy.com/2020/07/06/anti-snowball-design/
- Celia Wagar, "Comeback Mechanics & Slippery Slopes", CritPoints (2017): https://critpoints.net/2017/04/01/comeback-mechanics-2/
- Brandon Casteel, "The Balance of Power: Progression and Equilibrium in RTS Games", Game Developer (2017), partly read: https://www.gamedeveloper.com/design/the-balance-of-power-progression-and-equilibrium-in-real-time-strategy-games
- Riot Phroxzon, "Quick Gameplay Thoughts: Comeback Mechanics" (2022): https://www.leagueoflegends.com/en-us/news/dev/quick-gameplay-thoughts-2-25-comeback-mechanics/
- "The Snowball Effect and How to Avoid It in Game Design", Envato Tuts+: https://code.tutsplus.com/the-snowball-effect-and-how-to-avoid-it-in-game-design--cms-21892a

### Visuals and game feel
- Riot, "Clarity in League" (2021): https://www.leagueoflegends.com/en-au/news/dev/clarity-in-league/
- Peter Angstadt, "How to Reduce Visual Confusion in Your Game", Game Developer (2015): https://www.gamedeveloper.com/design/how-to-reduce-visual-confusion-in-your-game
- Pichlmair and Johansen, "Designing Game Feel: A Survey" (2020), partly read: https://arxiv.org/pdf/2011.09201
- dvdfu, "Practical Juicing for Game Devs": https://medium.com/@dvdfu/practical-juicing-for-game-devs-efe9b06c246b
- Stardock, "Dev Journal: Designing Alien Units" (2018): https://www.stardock.com/games/article/487404/dev-journal-designing-alien-units
- Okabe-Ito colorblind-safe palette (Okabe and Ito, "Color Universal Design"): https://jfly.uni-koeln.de/color/ (found in search, not fetched)

### Onboarding
- "Text-Based Game Tutorials Don't Work", GDevelop (2025): https://gdevelop.io/blog/improve-game-tutorials
- Alex Wawro, "The art of the tutorial", Game Developer (2015): https://www.gamedeveloper.com/design/the-art-of-the-tutorial-when-to-hold-a-player-s-hand-when-to-let-it-go
- Apple, "Onboarding for Games": https://developer.apple.com/app-store/onboarding-for-games/

### Not used
- An AIIDE paper on Lanchester models for RTS combat (ojs.aaai.org) was blocked by bot protection and is not cited.
- No source found covers FFA kingmaking directly. The guide marks that topic as judgment only.
