# Research notes and sources

What we know about the original Zone Control mods, and every source the design guide cites. Tags are explained in [../DESIGN.md](../DESIGN.md).

## The original Zone Control mods

Zone Control is a long-running custom map genre, from the original StarCraft through several StarCraft II versions. Noah's spec is inspired by Zone Control 4. Its community successor is **Zone Control CE**, run by the same league group.

### From Noah's research (2026-11-28)

Noah reviewed the first tutorial video, the Zone Control CE listing on sc2arcade.com, and part of the league's "Basic All Marine Build" video. Findings:

**Confirmed and already in the spec:** hotkeys, rally mechanics, nuke damage of 7,500 with falloff, crystal values, ring-to-unit mapping, counter chain, supply of 50 plus 5 per bunker, and the research list.

**Different from the spec** (each one is an open decision in DESIGN.md):

- **It is mainly a team game.** CE lobbies hold up to 12 players. Presets are 2v2v2v2, 3v3v3v3, 4v4, and a custom 1v1, with allies at cross spawns. (D1)
- **Matches are long.** Hosts can cap game length at 60, 75, or 90 minutes, or leave it uncapped. (D2)
- **The nuke is bought, not on a cooldown.** A 2019 patch cut its price to 3,500. (D3)
- **Upgrades go deep.** Default cap 30 levels; host options 20, 25, 30, 35, or 99. (D5)
- **Bunkers can be retired.** It takes several seconds and can be cancelled. (D6)

**Other rules:** income comes from killing enemy armies and bases; win by destroying every enemy bunker. AFK players are kicked after 2 minutes. Hosts can set an opening cease fire of 1 to 3 minutes (D9), resource trading between players, and an extra starting bunker in games of 4 or fewer players.

**Balance history:** tanks got repeated patches. Siege Breaker damage against structures went from 5,500 to 4,500 (v2.230, 2020). Upgraded tank splash area was cut by 20% (v2.181, 2019). The Marauder slow was nerfed (v2.231, 2021). A "Tankless Control" variant exists, which suggests some players find tanks frustrating. (D11)

**From the "Basic All Marine Build" video:** the player opens with a set upgrade pattern ("five five three two two"), then saves, presumably for a bunker. Killing enemy builders (SCVs) pays 35 minerals each and is called "huge" (D10). A screenshot at 1:48 game time shows about 30 Marines already on the field, and a minimap of nested square rings.

**Still unknown** (Noah's list, as of 2026-11-28): the arc of a typical match (first two minutes, middle, end), turning points, army sizes, how nukes are used, where fights happen, how much crystals and the watchtower matter. Reddit searches found nothing relevant; zcleagues.com was unreachable; no tournament footage has been reviewed yet.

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
- Zone Control league tutorial and "Basic All Marine Build" videos: reviewed by Noah, not re-checked here.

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
