# Zone Control design guide

This is the living design guide for Zone Control. Read it before working on gameplay, balance, visuals, UI, onboarding, or AI. Update it when you make or learn something that the next agent would otherwise have to rediscover.

| Doc | What it covers |
| --- | --- |
| This file | Pillars, the spec baseline, how decisions get made, open decisions, changelog |
| [design/balance.md](design/balance.md) | Combat math, unit roles, counters, economy, supply, upgrades, nuke, pacing, recommended config values |
| [design/visual-style.md](design/visual-style.md) | Palette, team colors, unit shapes, map look, effects ("juice") and their limits, sound, HUD |
| [design/onboarding.md](design/onboarding.md) | The first minute, contextual hints, how to measure whether new players get it |
| [design/ai.md](design/ai.md) | AI behaviors, army value, retreat logic, difficulty levels without cheating |
| [design/balance-testing.md](design/balance-testing.md) | How to use the headless runner: metrics, targets, sample sizes, workflow |
| [visuals/rendering-tech.md](visuals/rendering-tech.md) | Which renderer to use (Canvas 2D, PixiJS, three.js, raw WebGL2, Babylon.js, WebGPU), with benchmark numbers and a swap plan |
| [design/research-notes.md](design/research-notes.md) | What we know about the original Zone Control mods, and every source this guide uses |
| [visuals/art-direction.md](visuals/art-direction.md) | The art direction guide: the recommended "Night Board" direction, palettes, per-element specs, effects, UI look, and what the look needs from the renderer |
| [visuals/capture.md](visuals/capture.md) | The media capture tool: how to rerun the deterministic screenshots, MP4s and GIFs after every visual change |
| [visuals/performance.md](visuals/performance.md) | Rendering performance playbook: frame budget, instancing, fog, particles, post-processing costs, how to measure honestly. Applies to raw WebGL2 and three.js |

## How to read the labels

Every recommendation in these docs carries one of these tags, so you know how much weight it can bear.

- **[Spec]** Noah's build spec. This is the baseline. Change it only when Noah decides.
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

## Spec baseline (summary)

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

| # | Question | Spec baseline | Alternative and why | Guide's recommendation |
| --- | --- | --- | --- | --- |
| D1 | Free for all, or teams? | 1 human vs 3 AI, FFA | [Original ZC] Zone Control CE is mainly a team game (2v2v2v2, 3v3v3v3, 4v4; allies at cross spawns). | Keep FFA for v1. Add a 2v2 mode (human + AI ally) later; it is a gentler first game for new players because an ally absorbs pressure. Noah's brief [L] suggests even the solo version should use allies. |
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
| D28 | How the AI picks fights and defends | Spec: attack-move at the weakest reachable enemy bunker; retreat below 60% local value | [Judgment, build thread] "Reachable" is not defined. An AI with many bunkers was always defending somewhere with its whole army and never finished games. | In the build: reachable means within `reachBase + reachPerMinute x minutes` of the AI's nearest bunker. The AI gathers on its front line until it has `attackArmyMin` units. A threat smaller than half the AI's army gets a detachment worth 1.6x the threat (`AI_DEFEND`); only a big threat recalls everyone. |
| D29 | Tile map details | Noah: 8 x 8 tiles, corners cut out for an upgrade bay, tiles decide the spawn | [Judgment, build thread; details asked of Noah] Not yet known: bay size, what the bay does, where players start, whether bunkers snap to tiles. | In the build: tiles are 25 x 25 (`MAP.tiles`); each corner tile is a bay (`MAP.bayTiles = 1`) that nothing can enter or build in; a bunker must fit inside one tile (`MAP.bunkerWithinTile`) but can sit anywhere in it; each player starts on the outer tile next to their bay, rotated a quarter turn per player so both neighbours are equally far (`START.tile`). The bay has no function yet; upgrades are still bought from the menu (key 4). |
| D30 | Send first-time players into the tutorial automatically? | Not in spec | [Judgment, tutorial thread] Forcing it guarantees every new player learns the controls; offering it respects players who already know RTS games. | Offer it, do not force it: on a first visit the start screen highlights "New here?" with a big Start tutorial button next to Start match. Revisit if playtests show new players skipping it and then quitting. |
| D12 | Map control reward modes | Crystals plus watchtower | [Original ZC] CE has lobby options for "Mineral Shards / Tower Control / Zone Control" rewards. | Keep the spec. Note as a future option. |

### Visual decisions

From [visuals/art-direction.md](visuals/art-direction.md). The current look stays until Noah decides.

| # | Question | Current | Alternative and why | Guide's recommendation |
| --- | --- | --- | --- | --- |
| V1 | Art direction | Neon flat vector on near black | [Judgment + Researched] "Night Board": low-poly solid pieces with team color tops, soft shadows, a dark dusk board, glow only on effects. Keeps bright-on-dark readability and adds depth for screenshots. Daylight low-poly was considered and judged risky at 14 pixel units. | Night Board, starting as a 2.5D pass on the current Canvas renderer. |
| V2 | Camera in real 3D | Straight top-down [Spec says top-down] | [Judgment] A fixed tilt of about 60 degrees. Straight down hides the sides of 3D pieces. | Tilt, with no rotation. Decide after seeing the 2.5D pass. |
| V3 | Territory tint | Not in spec | [Judgment] Wash the ground near each bunker in its owner's color so map control reads at a glance. Display only. | Add it. |
| V4 | Team colors | Build uses blue, red, yellow, green | [Researched + Judgment] visual-style.md asks for a colorblind-safe blue, orange, pink, yellow, with red kept for danger. Neither set has been run through a color vision simulation yet. | Switch to the guide's set after that check. |

## Changelog

Add one line per change: date, what changed, why, and who decided.

- 2026-11-28: Added the "hybrid" concept (docs/visuals/concepts/hybrid/, scene in concepts/hybrid/) from Noah's notes on the first four: a muted board of separate beveled tile pieces whose ring shows through material (slate stone, brushed steel, plated, bronze tread), thin team-color rims on every piece, structure shadow maps plus true-shape unit shadows, a dim holo layer (tile unit labels, bays, rally line, nuke target), and a HUD that follows Zone Control's own layout (bottom console, framed minimap with clock, control-group tabs, selection panel, 3D unit preview, 5 x 3 hotkey grid, Scoreboard). Noah's direction: no bright, saturated or toy look, no extreme neon, glow only where it means something, tiles distinct but subtle like Catan. Scene alone is 23 to 30 draw calls; 45 to 53 with post and the preview. A pitch, not a decision; V1 stays open. (Concept art thread.)
- 2026-11-28: Tile colors reworked at Noah's request ("good colors that make sense"). The board now rises in value toward the center: cool slate outer tiles, steel teal, warm plum, and a bronze center with a pale gold border. Tiles stay low in saturation and darker than units so team and crystal colors stay the brightest things on screen. Upgrade bays get their own dark plate with stronger owner-colored stripes. All of it is `GROUND` in `src/render/palette.ts`, shared by both renderers and the minimap. Not yet checked with color vision deficiency emulation. (Rendering thread.)
- 2026-11-28: **V5 decided by Noah: the game renders with three.js.** The three.js world renderer is now the default (`src/render/three/`), behind a `WorldView` interface, with the Canvas 2D renderer kept as a fallback (`?renderer=2d`, or automatically when the browser has no GPU-accelerated WebGL2). It draws the 8x8 tile board with grooves and recessed corner bays, lit low-poly units and structures, a fog that dims the board instead of hiding it, muzzle flashes, and a nuke scorch mark. The look is a neutral placeholder for Night Board; every style number is in `src/render/three/style.ts` and `models.ts` so V1 can still go any way. It uses a fixed 60 degree tilt, which is V2's recommendation and is one number to change; V2 itself is still open. Frame rate on a real GPU is not yet measured. (Rendering thread.)
- 2026-11-28: Added the "sci-fi holo-map" concept (docs/visuals/concepts/holo-map/): a real-time three.js war-room table scene with 5 stills, an MP4 and a GIF, for Noah to compare art styles. Standalone code in concepts/holo-map/; no game code changed. Not a decision; V1 to V4 stay open. (Concept art thread.)
- 2026-11-28: Added the "bright toy diorama" style concept (visuals/concepts/toy-diorama/, scene code in concepts/toy-diorama/): four stills, a 13 s clip and a GIF for Noah to compare against other styles. A pitch only; V1 stays open. (Concept art thread.)
- 2026-11-28: Added a rendered Night Board concept (concepts/night-board/, a standalone three.js scene with a small visual battle sim) and its screenshots, MP4 and GIF in visuals/concepts/night-board/, so Noah can choose V1 from pictures. It shows V2 (tilt), V3 (territory tint) and V4 (team colors) as proposed, not decided. No game code changed. (Night Board concept thread.)
- 2026-11-28: Done-criteria check on the tile map. 800 units fighting: 55 to 60 fps with 1.7 to 3.7 ms of JS per frame in headless Chromium on a 4-core cloud VM (not a laptop; GPU compositing not measured). All 26 hotkeys and 3 mouse controls pass `tools/hotkeys.cjs`. Full browser match reached the right winner with no console errors. Start camera now frames the start bunker above the HUD. (Build thread.)
- 2026-11-28: Map reworked to Noah's 8 x 8 tile grid with corner upgrade bays (D29). Ring now comes from the tile. Crystal sites rescaled to the new ring sizes. Headless, normal, seeds 1 to 12: 12 of 12 finished, 9 in 15 to 25 min, 3 at 12 to 14 min; wins by seat 3/5/2/2. (Noah's correction; details are build-thread defaults.)
- 2026-11-28: Added the interactive tutorial (src/tutorial, offered from the start screen): a guided 12-step match against one scripted opponent, described in design/onboarding.md. Added the `Scenario` hook on Game, the `TUTORIAL` config block, and D30 (offer vs force the tutorial). Noah approved building it; the step design is the tutorial thread's judgment. (Tutorial thread.)
- 2026-11-28: Stage 7 (AI opponents) merged. Took D27 (structures take 10% of unit damage) and D28 (AI reach, gather, and defense detachments) as build-thread judgments, with 12-seed headless numbers. Fixed a fog rounding bias that let two corners see map features a cell sooner. (Build thread.)
- 2026-11-28: D4 decided by Noah: structures take 15% of nuke damage (`NUKE.structureMult = 0.15`). First nuke unlocks at 3:00 (`NUKE.firstReady`). (Noah, via the build thread.)
- 2026-11-28: Added the media capture tool (`npm run capture`, scripts/capture/, visuals/capture.md). It boots the real game headlessly at 1920x1080 on a virtual clock and records deterministic stills, MP4s and GIFs, so every visual change can be compared against the last one. No game code changed. (Capture thread, at Noah's request.)
- 2026-11-28: Added the "neon vector" concept style (docs/visuals/concepts/neon-vector/, scene in concepts/neon-vector/) so Noah can pick V1 from pictures: 4 stills, an MP4 and a GIF. Not a decision. No game code changed. (Neon vector concept thread.)
- 2026-11-28: Added `visuals/rendering-tech.md` (renderer comparison and benchmark; recommends three.js) and visual decision V5. Canvas 2D stays the baseline until Noah decides. (Research thread, at Noah's request.)
- 2026-11-28: Added the art direction guide (visuals/art-direction.md) recommending the "Night Board" direction, with a palette and shape sheet. Added visual decisions V1 to V4. Noted that the build's team colors differ from visual-style.md. No game code changed. (Art direction research thread.)
- 2026-11-28: Added visuals/performance.md, a rendering performance playbook with a frame budget (8 ms CPU, about 6.6 ms GPU, 30 draw calls) for 800+ units. All figures are estimates until measured; no game code changed. (Research thread, at Noah's request.)
- 2026-11-28: Game build stages 1 to 3 merged. Unit names in code are Trooper, Raider, Brute, Sniper, Howitzer (guide updated to match); Howitzer supply 4. Took D8 (first extra bunker 300), D10 (builder 35, bunker 150), D19 (rocks off by default, `MAP.rocks`). Added D25 (replacement builder) and D26 (armor formula) as build-thread judgments. (Build thread.)
- 2026-11-28: Added Noah's fourth brief (two casted pro matches: tanks and range decide games, nukes saved for tank fights, builder sniping, outward expansion, 25 to 40 minute games). Added D22 to D24; updated D2, D3, D11, D16; updated balance.md and ai.md. Spec stays the baseline.
- 2026-11-28: Added Noah's third brief (observed matches: bunker HP 50,000, open map, army sizes, 43 to 49 minute games). Revised D4 to a 0.15 nuke structure multiplier; added D18 to D21. Spec stays the baseline.
- 2026-11-28: Added Noah's full ZC4/CE research brief to research-notes.md with its H/M/L confidence tags; added open decisions D13 to D17. Spec stays the baseline.
- 2026-11-28: First version of the guide written from research and the spec. Open decisions D1 to D12 recorded. (Guide author, at Noah's request.)
