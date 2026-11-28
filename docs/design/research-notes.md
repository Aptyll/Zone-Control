# Research notes and sources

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
