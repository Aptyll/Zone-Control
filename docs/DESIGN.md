# Centerfall design guide

This is the living design guide for Centerfall, called Zone Control until 2026-12-24. "The original Zone Control" always means the StarCraft II arcade game. Read it before working on gameplay, balance, visuals, UI, onboarding, or AI. Update it when you make or learn something that the next agent would otherwise have to rediscover.

| Doc | What it covers |
| --- | --- |
| This file | Pillars, the spec baseline, how decisions get made, open decisions, changelog |
| [design/original-reference.md](design/original-reference.md) | **The baseline for rules and numbers:** what the original Zone Control does, how sure we are, and where we still differ |
| [design/balance.md](design/balance.md) | Combat math, unit roles, counters, economy, supply, upgrades, nuke, pacing, recommended config values |
| [design/visual-style.md](design/visual-style.md) | Palette, team colors, unit shapes, map look, effects ("juice") and their limits, sound, HUD |
| [design/audio.md](design/audio.md) | Sound and music: what each event sounds like, how big fights stay clear, how to add or check a sound |
| [design/onboarding.md](design/onboarding.md) | The first minute, contextual hints, how to measure whether new players get it |
| [design/controls.md](design/controls.md) | How fast and how the game answers clicks and keys, orders that wait for a target, how to test controls |
| [design/menus.md](design/menus.md) | The main menu, pause and end screens: how they are put together, and how to add a page or a part |
| [design/ai.md](design/ai.md) | AI behaviors, army value, retreat logic, difficulty levels without cheating |
| [design/movement.md](design/movement.md) | How armies walk, where each soldier stops, how they get past each other, and how to measure it |
| [design/balance-testing.md](design/balance-testing.md) | How to use the headless runner: metrics, targets, sample sizes, workflow |
| [design/player-profile.md](design/player-profile.md) | The profile, the match history and the details of a match: where it is kept, how the screens work, and what accounts would need |
| [design/replays.md](design/replays.md) | Watching a match again: what the player gets, how a tape works, what a new class in the simulation needs |
| [design/collection.md](design/collection.md) | Skins, backgrounds, profile pictures, levels and crates: the rules, what a match pays, how to add an item |
| [visuals/skins.md](visuals/skins.md) | How unit skins look: the rules that keep teams and unit types readable, how to check them, how to add one |
| [design/matchmaking.md](design/matchmaking.md) | Quick match, computers in empty seats, new-player protection, leaving, quick messages, skill without accounts |
| [visuals/rendering-tech.md](visuals/rendering-tech.md) | Which renderer to use (Canvas 2D, PixiJS, three.js, raw WebGL2, Babylon.js, WebGPU), with benchmark numbers and a swap plan |
| [design/research-notes.md](design/research-notes.md) | What we know about the original Zone Control mods, and every source this guide uses |
| [visuals/art-direction.md](visuals/art-direction.md) | The art direction guide: the recommended "Night Board" direction, palettes, per-element specs, effects, UI look, and what the look needs from the renderer |
| [visuals/arena.md](visuals/arena.md) | The normal look, "Light Lines": floor, tiles, pillbox bunker, rules for changing it, where the numbers live |
| [visuals/backgrounds.md](visuals/backgrounds.md) | What stands around the arena behind the main menu and in films: the eight there are, their rules, how to add one |
| [visuals/landing.md](visuals/landing.md) | The landing page: its job and rules, which address opens what, and how to film the game again |
| [visuals/capture.md](visuals/capture.md) | The media capture tool: how to rerun the deterministic screenshots, MP4s and GIFs after every visual change |
| [visuals/performance.md](visuals/performance.md) | Rendering performance playbook: frame budget, instancing, fog, particles, post-processing costs, how to measure honestly. Applies to raw WebGL2 and three.js |

## How to read the labels

Every recommendation in these docs carries one of these tags, so you know how much weight it can bear.

- **[Spec]** Noah's build spec from November. Since 2026-12-24 the original game comes first where the two differ (see below).
- **[Researched]** Backed by a cited source (see `design/research-notes.md`). The source may be about other games, so the transfer to Zone Control can still be wrong.
- **[Original ZC]** What the original StarCraft II Zone Control mods do, from Noah's research and the mod listings. Where Noah's brief gives a confidence tag, it is kept: [H] stated in a source, [M] one source or one game, [L] inference.
- **[Judgment]** The guide author's own reasoning or a starting value picked to fill a gap. Treat it as a hypothesis to test, not a fact.
- **[Measured]** A number from the headless runner or a playtest. Include date and commit. None yet, because the game is still being built.

## Assumptions this guide was written under

Written 2026-11-28, while the first build was in progress on another branch and no game code was on `main` yet.

- Unit names follow the build thread: **Trooper** (spec Marine), **Raider** (Reaper), **Brute** (Marauder), **Sniper** (Ghost), **Howitzer** (Siege tank). Supply is 1 per infantry unit and 4 per Howitzer, with a hard cap of 200 per player. If the code changes names, update this guide.
- Config key names are not quoted here because the config file did not exist yet. Match the concepts to whatever `src/config.ts` uses.
- Attack cooldowns, unit radii, ring sizes, nuke radius, bounties above Trooper, and upgrade costs were not in the spec. The values proposed in `design/balance.md` are **[Judgment]** starting points derived from the formulas there, not tested numbers.

## Design pillars

These decide close calls. When two goals conflict, the higher pillar wins.

1. **Readable in one glance.** [Spec + Researched] A new player should understand the game in one minute, and anyone should be able to tell who is winning a fight from a still screenshot. Riot's clarity guidelines and the "desaturate a screenshot" test are the standard (see `design/visual-style.md`).
2. **Attention goes to the army, not the base.** [Spec] Units are free and constant. Every system should push decisions toward where to fight, when to retreat, and where to expand. Avoid anything that asks for busywork (manual production, micro-managing builders).
3. **Map control is power.** [Spec] Inner rings spawn stronger units and are contested by everyone. The center should be the obvious goal and the obvious danger.
4. **Fights are big, fast, and feel great.** [Spec + Researched] Large blobs, quick resolution, strong but brief feedback. Juice supports clarity and never hides it.
5. **A lead is an advantage, not a win.** [Researched] Snowball is natural in this genre (Lanchester's square law favors the bigger blob). Keep earned paths back for a player who is behind, but let a clearly winning player finish the game. See "Snowball and comeback" in `design/balance.md`.
6. **Everything tunable, everything testable.** [Spec] All numbers in one config file. The simulation runs headless so balance claims come with data.

## Baseline

**Noah, 2026-12-24:** "make sure the game is as similar to the original sc2 arcade game zone control as possible. They got a lot right, and I don't want to mess it up. Ask me if you're ever going to try and deviate."

So [design/original-reference.md](design/original-reference.md) is the baseline for rules and numbers. The spec summary below is kept as history. It still holds for what the original has no answer to: the AI, performance, and the done criteria. Noah confirmed the same day that the original's numbers replace the spec's everywhere, nukes without a warning included (D32).

### The November spec (summary)

The full spec is Noah's first message in the "Build Zone Control browser RTS" thread. Key numbers, all **[Spec]**:

- 200 x 200 square map, four concentric rings. Outer ring spawns Troopers, second Raiders, third Brutes, center Snipers. **Corrected by Noah (2026-11-28):** the map is an 8 x 8 grid of tiles with the corners cut out for an upgrade bay, and the tile a bunker sits on decides its unit. Rings are tile rings: outer (24 tiles), second (20), third (12), center (the middle 2 x 2). See D29. Crystals: blue 50, red 100, purple 250. One central watchtower. Fog of war with explored areas dimmed.
- Units: Trooper 50 hp / 6 dmg / range 5 / speed 3 / every 2 s. Raider 60 / 8 / 4 / 5 / 3 s. Brute 125 / 12 / 6 / 3 / 4 s, slows. Sniper 100 / 25 / 9 / 3 / 5 s. Howitzer 200 / 40 splash / 12 / 2, built for 200.
- Counters: Sniper 1.5x vs Brute, Brute 1.5x vs Raider, Raider 1.5x vs Trooper. Trooper bounty 2, scaling with tier.
- Bunkers 5,000 hp, do not shoot. Bunker 300 minerals, +50 per bunker owned. Depot 100 (+10 supply). Sensor tower 150. Shield tower 150. Second builder 100.
- Supply cap starts at 50, +5 per bunker; bunkers pause at the cap.
- Nuke: 90 s cooldown, 3 s warning visible to all, 7,500 damage at center falling linearly to zero, hits everything, kills pay bounty.
- Upgrades: weapons and armor per unit type to level 10, bunker health, six one-time researches.
- AI: three difficulties, no vision or income cheats at normal.
- Done when: full match vs 3 AI has a correct winner; 800 units at 60 fps; all hotkeys work; headless AI-vs-AI match lasts 15 to 25 simulated minutes; no console errors.

## Open decisions for Noah

These are places where research, the original mods, or the math point away from the spec. The spec value stays in the game until Noah decides. Keep this list current: when an item is decided, move it to the changelog with the answer.

**Update 2026-12-24:** "match the original" settles D2 to D8, D10, D11, D13 to D27 and D31 with the original's own numbers ([design/original-reference.md](design/original-reference.md)); their rows below are history. D9, D12, D28, D29 and D30 stand as built. **D32** decided by Noah: no nuke warning. **D1** decided by Noah: 2v2v2v2 is in and is the default, with free for all as a second choice. **D12** is settled: the published 2v2v2v2 presets use crystals, like ours.

| # | Question | Spec baseline | Alternative and why | Guide's recommendation |
| --- | --- | --- | --- | --- |
| D33 | Talking in quick match (**decided: typed chat everywhere**) | Built | [Base] StarCraft II, and so the original, has free typing. Alternative was ready-made messages only. | Noah, 2026-12-24: typed chat, like StarCraft II. Comes with muting, a word filter and reporting; see [design/matchmaking.md](design/matchmaking.md). |
| D34 | A partner leaves a match (**decided: you command both armies**) | A computer took over | Alternative was a computer partner. What the original does was not checked. | Noah, 2026-12-24: the remaining partner commands both. Built: `World.handOver`. A computer plays only when no person is left on the team. |
| D35 | Your bunkers are gone, but your computer partner fights on (**decided: you may take over its army**) | You watched, or left | [Original ZC] No answer: a player without bunkers is out, and it has no computer partners. | Noah, 2026-12-25: yes, as a button. Built: "Take command" in the panel for players without bunkers (`World.successor`). |
| D36 | When friends in the front row are shooting, may those behind push them forward? (**decided: no, they walk around, like in StarCraft II**) | They pushed | [Researched, from guides and forum posts] In StarCraft II whoever shoots stands firm, and the others walk around to the sides. | Noah, 2026-12-25, on a card with a film: walk around. Built: `src/sim/front.ts`. What it changed: [design/movement.md](design/movement.md#the-front-row). |
| D32 | Nuke warning (**decided: none**) | 3 s, visible to all | [Original ZC, from the map file] None: the blast comes the moment the builder gives the order. | Match the original (built). `NUKE.warning = 3` brings the warning back. |
| D1 | Free for all, or teams? (**decided: both, teams first**) | 1 human vs 3 AI, FFA | [Original ZC] Zone Control CE is mainly a team game (2v2v2v2, 3v3v3v3, 4v4; allies at cross spawns). | Keep FFA for v1. Add a 2v2 mode (human + AI ally) later; it is a gentler first game for new players because an ally absorbs pressure. Noah's brief [L] suggests even the solo version should use allies. |
| D2 | Match length | 15 to 25 simulated minutes | [Original ZC] CE hosts can cap games at 60, 75, or 90 minutes. Casted pro games typically run 25 to 40 minutes, long ones past an hour (medium); two other observed matches ended near 43 and 49; one narrated league game took about 22 [M]. | Keep 15 to 25 for single player vs AI: browser sessions are short and a new player should finish a first match. Bunker HP (D18) is the main dial if Noah wants longer games. |
| D3 | Nuke: cooldown or purchase? | Free, 90 s cooldown | [Original ZC] Bought, 3,500 minerals after a 2019 patch. Pro players save nukes for tank fights and counter by sniping the builder carrying it (medium); each team appeared to have two (low). | See D4 first. Either way, add a structure damage multiplier. If kept free, delay the first nuke to 3:00. |
| D4 | Can one nuke kill a bunker? | Yes: 7,500 at center beats 5,000 hp | [Original ZC, high] The original bunker shows 50,000 hp, so a 7,500 nuke does at most 15% of a bunker. Nukes there hit armies, not bases. [Judgment] With the spec numbers, a free nuke every 90 s deletes a full-health bunker, and every player starts with one. | Structures take 15% of nuke damage (1,125 max vs a 5,000 bunker), keeping the original ratio. |
| D5 | Upgrade level cap | 10 per stat | [Original ZC] CE default is 30, host range 20 to 99. ZC2 used 15. Ultra used 100. | Keep 10 for short matches. Revisit together with D2. |
| D6 | Bunker retiring (sell or remove) | Not in spec | [Original ZC] CE lets a player retire a bunker; it takes several seconds and can be cancelled. Lets you move production to a better ring. | Add later, with a partial refund (for example 50%). Low priority. |
| D7 | Close the counter loop? | Sniper > Brute > Raider > Trooper, nothing beats Sniper | [Judgment] An open chain makes the top tier strictly best. A loop gives outer-ring bunkers a late-game job. | Add Trooper 1.5x vs Sniper (cheap swarm beats expensive sniper). |
| D8 | Bunker price formula | "300, rises 50 per bunker owned" | Ambiguous: does the first extra bunker cost 300 or 350? | `cost = 300 + 50 x (owned - 1)`, so the first purchase is 300. |
| D9 | Opening grace period | None | [Original ZC] CE hosts can set a 1 to 3 minute cease fire. | On Easy only, AIs do not attack the human for the first 90 s. Gives new players time to read the hints. |
| D10 | Rewards for killing bunkers and builders | Not in spec | [Original ZC] Killing an enemy builder pays 35 and players call it "huge"; CE pays for killing bases. | Builder 35, bunker 150. Helps the game end on time. |
| D11 | Howitzer limits | None | [Original ZC] CE patched tanks repeatedly (structure damage cut, upgraded splash area cut by 20%) and a "Tankless Control" variant exists, which suggests tanks frustrate players. In casted pro games tanks decide the late game and both were won by the side with more tanks and range (high). | Watch the Howitzer share of kills in testing (target under 20%). If it is higher, cut splash radius first. |
| D13 | Upgrades vs new bunkers: which is the main mineral sink? | Not stated; guide prices a bunker at 2 to 3 income minutes and targets a second bunker around 3 to 4 minutes | [Original ZC, M] A strong player stays on one bunker for 5 to 6 minutes and prefers upgrades because "they can kill bunkers but they can't kill your upgrades". Noah calls upgrades vs production the core tension. | Keep that tension: permanent upgrades vs killable production. Test whether the AI ever reaches a 5 to 6 minute second bunker; do not force it until Noah picks a target. |
| D14 | Mercenary upgrade for bunkers | Not in spec | [Original ZC, H] Mercenary bunkers or upgrades make units stronger without adding supply or production. Gives a late-game sink when bunker space runs out. | Add after v1 as a per-bunker upgrade. Low priority. |
| D15 | Sentry turrets | Not in spec | [Original ZC, H, confirmed again by the tutorial] The builder can drop temporary high-HP sentry turrets, used to distract and help kill; a research doubles their duration from 60 s to 120 s. | Leave out of v1 to keep the builder menu short for new players. Revisit with D16. |
| D16 | More upgrade types | Weapons and armor per unit type, bunker health | [Original ZC] Pro games show five tracks: armor, damage, range, regen, speed (medium); the tutorial also lists building armor, building regen, bunker capacity (high). Late games become a range race (18 to 23 vs 7, called "range cheesing"). | Add regen and speed first, since they support retreat-and-reengage play. If range is added, cap it (for example +3) so fights stay on screen. |
| D17 | Trooper (Marine) kill bounty | 2 | [Original ZC, M] One video shows 5 per Marine kill. | Keep 2 until income is measured; bounty and prices should be tuned together in income minutes (balance.md section 4). |
| D18 | Bunker HP | 5,000 | [Original ZC, high] The tutorial shows 50,000. Combined with the 7,500 nuke, that makes bunkers durable and games long (43 to 49 min observed). | Keep 5,000 for the 15 to 25 minute target, with the D4 nuke multiplier. Raise it only together with D2. |
| D19 | Chokepoints and obstacles | Not in spec (the build thread added a few rocks by default) | [Original ZC, medium] An open grid of tiles with no chokepoints; a crystal pillar row borders the inner area (blocking unknown). | Keep the map open, as in the original; open ground keeps fights large and readable. If rocks stay, keep them small and outside the center. |
| D20 | Supply cap and depots | Cap 50, +5 per bunker, +10 per depot, hard cap 200 | [Original ZC] Observed caps were 50 at 10:00, 60 at 20:00, 80 to 105 at 40:00. Depots seem to be a late purchase. | Keep the spec. Expect real armies of 50 to 120, well under 200. Check this in headless runs. |
| D21 | Sensor tower and watchtower value | Sensor 150; watchtower gives wide vision | [Original ZC, medium/low] Sensor towers are standard from about 10:00; by mid game their overlap covers most of the map, so the watchtower matters little. | Keep the spec, but give the watchtower something beyond vision only if testing shows nobody contests it. |
| D22 | How Howitzers are made and priced | Builder builds one for 200 | [Original ZC, medium] Tanks come from a tank bunker type and cost about 1,500, against about 250 for a second bunker. | Keep the builder purchase, but raise the price toward 3 to 5 bunkers' worth (for example 600 to 900) if testing shows Howitzer spam. Watch Howitzer kill share. |
| D23 | Where the AI expands | "Buys a bunker in the innermost ring it can hold" | [Original ZC, low to medium] Strong players expand outward in their own lane, behind what they hold, and hold the center with army, later shield towers and tanks. Expanding before about 40 supply was punished. | Keep the spec rule on Hard for pressure, but on Easy and Normal prefer safe spots behind the army. Add the 40-supply expansion gate. |
| D24 | Second bunker price | 300 | [Original ZC, medium] Appears to be 250, and early upgrade levels 50. | Keep 300; it is close. Re-derive from measured income. |
| D25 | Replacement builder | Not in spec | [Judgment, build thread] Without a builder a player can never build, repair, or nuke again, which can soft-lock a match. | In the build: a player with bunkers but no builder gets a free one from a bunker after 60 s (config `BUILD.replacementBuilderDelay`). |
| D26 | How armor upgrades reduce damage | "Weapons and armor levels", formula not given | [Judgment, from this guide's balance notes] Flat per-hit armor would zero out 6-damage Troopers at high levels. | In the build: base armor is flat, armor levels and shield aura reduce damage by percentage: taken = max(0.5, raw - base) / (1 + 0.1 x levels). |
| D27 | How fast units kill bunkers | Spec: bunkers 5,000 HP, unit damage as listed, no structure modifier | [Judgment, build thread, from headless runs] With full damage, 30 Troopers kill a 5,000 HP bunker in under a minute and normal-difficulty matches ended in 4 to 8 minutes. The research says original bunkers have 50,000 HP. | In the build: structures take 10% of unit damage after armor (`COMBAT.structureDamageMult = 0.1`), which keeps the spec's 5,000 HP visible in the UI while matching the original's slower sieges. 12-seed normal runs: 11 of 12 finished, 9 in the 15 to 25 minute target. Noah may prefer raising bunker HP instead; the effect on match length is the same. |
| D28 | How the AI picks fights and defends | Spec: attack-move at the weakest reachable enemy bunker; retreat below 60% local value | [Judgment, build thread] "Reachable" is not defined. An AI with many bunkers was always defending somewhere with its whole army and never finished games. | In the build: reachable means within `reachBase + reachPerMinute x minutes` of the AI's nearest bunker. A threat smaller than half the AI's army gets a detachment worth 1.6x the threat (`AI_DEFEND`); only a big threat recalls everyone. Since 2026-12-25 the AI goes out with a nearly full army, leaves lost fights early, recovers at a bunker, does not feed a siege, and turns on a computer team that runs away with the match (`AI_FIGHT`), see [design/ai.md](design/ai.md#how-it-plays-now). |
| D29 | Tile map details | Noah: 8 x 8 tiles, corners cut out for an upgrade bay, tiles decide the spawn | [Judgment, build thread; details asked of Noah] Not yet known: bay size, what the bay does, where players start, whether bunkers snap to tiles. | In the build: tiles are 25 x 25 (`MAP.tiles`); each corner tile is a bay (`MAP.bayTiles = 1`) that nothing can enter or build in; a bunker must fit inside one tile (`MAP.bunkerWithinTile`) but can sit anywhere in it; each player starts on the outer tile next to their bay, rotated a quarter turn per player so both neighbours are equally far (`START.tile`). The bay has no function yet; upgrades are still bought from the menu (key 4). |
| D30 | Send first-time players into the tutorial automatically? | Not in spec | [Judgment, tutorial thread] Forcing it guarantees every new player learns the controls; offering it respects players who already know RTS games. | Offer it, do not force it: on a first visit the start screen highlights "New here?" with a big Start tutorial button next to Start match. Revisit if playtests show new players skipping it and then quitting. |
| D31 | Howitzer siege mode | Not in spec (Howitzers fire on the move) | [Judgment, siege tank thread, 2026-12-22] Only under `?art=forge`. D deploys or packs up. Packed: 18 damage at range 8. Deployed: cannot move, 55 damage with 2.8 splash at range 16, cannot hit closer than 4, shells land where the target was heading. 2.6 s to deploy, 2.0 s to pack. AI guns take turns moving up during a push, and dig in less from minute 18 on, because dug-in lines could stall a match until the 60 minute cap. With that, AI vs AI over 36 seeds: every game finished, average 17.9 min, 29 of 36 in the 15 to 25 minute target, longest 42.8 min (seed 6, which takes 23 min without siege mode). | Off by default, so the normal game's balance is unchanged. Decide whether it joins the main game after playing it. |
| D12 | Map control reward modes | Crystals plus watchtower | [Original ZC] CE has lobby options for "Mineral Shards / Tower Control / Zone Control" rewards. | Keep the spec. Note as a future option. |

### Visual decisions

From [visuals/art-direction.md](visuals/art-direction.md). The current look stays until Noah decides.

| # | Question | Current | Alternative and why | Guide's recommendation |
| --- | --- | --- | --- | --- |
| V1 | Art direction | **Decided by Noah, 2026-12-24: "Light Lines"**, a dim training-simulator floor with the forge units. The bunker is V5. See [visuals/arena.md](visuals/arena.md). | Earlier candidates: neon flat vector, Night Board, daylight low-poly, Harrow Quarry, Panel Cut, Stepped Board. | Settled. |
| V2 | Camera in real 3D | A fixed tilt of 60 degrees, no rotation. Built that way, and used in the still Noah approved. | Straight top-down [Spec says top-down]. It hides the sides of 3D pieces. | Keep the tilt. |
| V3 | Territory tint | Not in spec | [Judgment] Wash the ground near each bunker in its owner's color so map control reads at a glance. Display only. | Add it. |
| V4 | Team colors | Build uses blue, red, yellow, green | [Researched + Judgment] visual-style.md asks for a colorblind-safe blue, orange, pink, yellow, with red kept for danger. Neither set has been run through a color vision simulation yet. | Switch to the guide's set after that check. |
| V5 | Bunker shape | **Picked by Noah, 2026-12-24: the Pillbox, closed, with soldiers firing from inside like the original's bunker and never in view.** See [visuals/arena.md](visuals/arena.md). | Earlier candidates: Courtyard, Four Towers, and the hangar with its ramp. | Done. Second version built, waiting for his look. |

## Changelog

Add one line per change: date, what changed, why, and who decided.

- 2026-12-25: New pictures of the six units and six buildings in the match HUD: finer models, one warm lamp high on the left like the hall's, highlights that stay white on every player's color, dark glass, and faces in the upper half where no name covers them. The old ones looked flat and plastic. All 81 signs of the interface, from Move to the medals, are drawn anew as solid shapes cut from metal and lit like the slabs, because thin outlines looked borrowed and got lost when small. Numbers keep their width while they count. See [visuals/hud.md](visuals/hud.md#icons) and [visuals/forge-units.md](visuals/forge-units.md#portraits). (Noah: "make a beautiful game", as a craft; a fresh critic named the icons and portraits; HUD thread decided.)
- 2026-12-25: Soldiers no longer twitch left and right in a jam, reward numbers start above the soldier who falls, and wreckage is matte and sooty. Found by going through fights frame by frame; `tools/motion-check.cjs` measures the twitching. Looks only. (Arena thread.)
- 2026-12-25: At normal play zoom soldiers and Howitzers have darker metal and fewer tiny highlights, so each reads as one shape in a crowd. Skins take part of it, models and close-ups are unchanged. Two fresh critics named this. (Arena thread.)
- 2026-12-25: The landing page, the loading screen and the page for wrong addresses have the game's calmer blue. Since the match HUD got it, the name and the main button changed color between the page and the menu. A test now compares the colors. (Landing page thread, following the HUD thread.)
- 2026-12-25: Smoke is cool charcoal in place of brown, gunfire lights a smaller and whiter spot, and a fallen bunker burns dark within a second. The fresh critic saw grime and rust in all three. Looks only. (Arena thread.)
- 2026-12-25: Three skins had the names of animals: Tiger, Hawk and Dragonscale are called Warpaint, Slipstream and Scale Mail now, because Noah does not like animals as pictures. They look the same, and whoever has one keeps it.
- 2026-12-25: The inner rings of the floor are darker, and the mist around the center is one smooth low bank instead of many puffs. A second fresh critic said the middle of the board looked flat and gray, and the mist like smudges. The line that blocks sight is where it was. (Arena thread.)
- 2026-12-25: Smoke has a lit and a dark side, the nuke's ring is a thin line that fades sooner, and a Howitzer's hit is clearly bigger than a soldier's. A fresh critic could not tell the weapons apart by size. Looks only, blast areas are as before. (Arena thread.)
- 2026-12-25: The heaviest fights run smoothly again. With 800 soldiers a tick costs 4.0 instead of 5.5 ms, which is just within the budget, and the slowest one 13 instead of 43: now and then a search for a place in the front row had run in circles. Soldiers also search half as often. Fights and attacks on bunkers last as long as before. `npm run movement` has a new scene in which soldiers fall (`battle`) and shows how often they turn back. Numbers in [visuals/performance.md](visuals/performance.md#2-frame-budget). (Movement thread.)
- 2026-12-25: The fourth special skin: a Knight Sniper, with a long shield down its back, a pointed helmet with a lens over one eye, and a rifle built like a tournament lance. It completes the matching knights that Noah chose: every soldier has one now. The first version had a wide shield and looked as much like a Raider as like a Sniper from far away; a shield as slim as the Sniper's mantle fixed it. The check that found this now gives the same answer every time, and `overlap.py` finds parts that reach into each other while a unit moves ([visuals/skins.md](visuals/skins.md#special-skins)).
- 2026-12-25: The match HUD is made of one material now, the same as the arena: slabs with black seams, corners cut at 45 degrees where a group ends, light from the upper left, and an inlaid line that says what is chosen, under fire or suggested. Tabs, unit display, orders, minimap, tips, the card at the mouse, the tutorial and the replay controls all use it. The unit display is always exactly as wide as the tabs, whether it shows one soldier or twenty buildings, so nothing jumps when the selection changes. Orders are larger, with the picture and the words apart. The dark shade behind the console is gone, and the player colors in the HUD are quieter than on the battlefield. Noah asked for the next round of polish ("let's keep hammering away at this as if it were a masterpiece or craft"); the look is this thread's choice, agreed with the thread that owns the board ([visuals/hud.md](visuals/hud.md#slabs)).
- 2026-12-25: Quieter board, so the armies are the loudest thing on it: the steam around the center is a low mist, rings under selected units are about a third smaller and thinner, and health bars use muted green, amber and red, the same three as the HUD. Bunkers got a glossy roof with a smooth sign and ribs of lighter steel. Looks only. (A fresh critic and the HUD thread pointed at these, arena thread decided.)
