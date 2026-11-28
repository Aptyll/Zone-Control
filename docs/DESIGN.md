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
| [design/research-notes.md](design/research-notes.md) | What we know about the original Zone Control mods, and every source this guide uses |

## How to read the labels

Every recommendation in these docs carries one of these tags, so you know how much weight it can bear.

- **[Spec]** Noah's build spec. This is the baseline. Change it only when Noah decides.
- **[Researched]** Backed by a cited source (see `design/research-notes.md`). The source may be about other games, so the transfer to Zone Control can still be wrong.
- **[Original ZC]** What the original StarCraft II Zone Control mods do, from Noah's research and the mod listings. Where Noah's brief gives a confidence tag, it is kept: [H] stated in a source, [M] one source or one game, [L] inference.
- **[Judgment]** The guide author's own reasoning or a starting value picked to fill a gap. Treat it as a hypothesis to test, not a fact.
- **[Measured]** A number from the headless runner or a playtest. Include date and commit. None yet, because the game is still being built.

## Assumptions this guide was written under

Written 2026-11-28, while the first build was in progress on another branch and no game code was on `main` yet.

- Unit names follow the build thread: **Trooper** (spec Marine), **Striker** (Reaper), **Warden** (Marauder), **Marksman** (Ghost), **Howitzer** (Siege tank). Supply is 1 per infantry unit and 3 per Howitzer, with a hard cap of 200 per player. If the code changes names, update this guide.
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

- 200 x 200 square map, four concentric rings. Outer ring spawns Troopers, second Strikers, third Wardens, center Marksmen. Crystals: blue 50, red 100, purple 250. One central watchtower. Fog of war with explored areas dimmed.
- Units: Trooper 50 hp / 6 dmg / range 5 / speed 3 / every 2 s. Striker 60 / 8 / 4 / 5 / 3 s. Warden 125 / 12 / 6 / 3 / 4 s, slows. Marksman 100 / 25 / 9 / 3 / 5 s. Howitzer 200 / 40 splash / 12 / 2, built for 200.
- Counters: Marksman 1.5x vs Warden, Warden 1.5x vs Striker, Striker 1.5x vs Trooper. Trooper bounty 2, scaling with tier.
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
| D2 | Match length | 15 to 25 simulated minutes | [Original ZC] CE lets hosts cap games at 60, 75, or 90 minutes; Noah expects 20 to 60+ minutes. One narrated league game took about 22 minutes [M]. | Keep 15 to 25 for single player vs AI. Browser sessions are short and a new player should finish a first match. |
| D3 | Nuke: cooldown or purchase? | Free, 90 s cooldown | [Original ZC] Bought, 3,500 minerals after a 2019 patch. | See D4 first. Either way, add a structure damage multiplier. If kept free, delay the first nuke to 3:00. |
| D4 | Can one nuke kill a bunker? | Yes: 7,500 at center beats 5,000 hp | [Judgment] A free nuke every 90 s that deletes a full-health bunker makes early elimination likely, since every player starts with one bunker. | Nuke deals 50% to structures (3,750 max). Two nukes or a nuke plus an army still kill a bunker. |
| D5 | Upgrade level cap | 10 per stat | [Original ZC] CE default is 30, host range 20 to 99. ZC2 used 15. Ultra used 100. | Keep 10 for short matches. Revisit together with D2. |
| D6 | Bunker retiring (sell or remove) | Not in spec | [Original ZC] CE lets a player retire a bunker; it takes several seconds and can be cancelled. Lets you move production to a better ring. | Add later, with a partial refund (for example 50%). Low priority. |
| D7 | Close the counter loop? | Marksman > Warden > Striker > Trooper, nothing beats Marksman | [Judgment] An open chain makes the top tier strictly best. A loop gives outer-ring bunkers a late-game job. | Add Trooper 1.5x vs Marksman (cheap swarm beats expensive sniper). |
| D8 | Bunker price formula | "300, rises 50 per bunker owned" | Ambiguous: does the first extra bunker cost 300 or 350? | `cost = 300 + 50 x (owned - 1)`, so the first purchase is 300. |
| D9 | Opening grace period | None | [Original ZC] CE hosts can set a 1 to 3 minute cease fire. | On Easy only, AIs do not attack the human for the first 90 s. Gives new players time to read the hints. |
| D10 | Rewards for killing bunkers and builders | Not in spec | [Original ZC] Killing an enemy builder pays 35 and players call it "huge"; CE pays for killing bases. | Builder 35, bunker 150. Helps the game end on time. |
| D11 | Howitzer limits | None | [Original ZC] CE patched tanks repeatedly (structure damage cut, upgraded splash area cut by 20%) and a "Tankless Control" variant exists, which suggests tanks frustrate players. | Watch the Howitzer share of kills in testing (target under 20%). If it is higher, cut splash radius first. |
| D13 | Upgrades vs new bunkers: which is the main mineral sink? | Not stated; guide prices a bunker at 2 to 3 income minutes and targets a second bunker around 3 to 4 minutes | [Original ZC, M] A strong player stays on one bunker for 5 to 6 minutes and prefers upgrades because "they can kill bunkers but they can't kill your upgrades". Noah calls upgrades vs production the core tension. | Keep that tension: permanent upgrades vs killable production. Test whether the AI ever reaches a 5 to 6 minute second bunker; do not force it until Noah picks a target. |
| D14 | Mercenary upgrade for bunkers | Not in spec | [Original ZC, H] Mercenary bunkers or upgrades make units stronger without adding supply or production. Gives a late-game sink when bunker space runs out. | Add after v1 as a per-bunker upgrade. Low priority. |
| D15 | Sentry turrets | Not in spec | [Original ZC, H] The builder can build high-HP sentry turrets, used to distract and help kill; a research doubles their duration from 60 s to 120 s. | Leave out of v1 to keep the builder menu short for new players. Revisit with D16. |
| D16 | More upgrade types | Weapons, armor, bunker health | [Original ZC, M] Also health, health regeneration, movement speed, bunker capacity. Regen and speed make hit-and-run retreats viable. | Consider regen and speed first, since they support the retreat-and-reengage play the spec wants. |
| D17 | Trooper (Marine) kill bounty | 2 | [Original ZC, M] One video shows 5 per Marine kill. | Keep 2 until income is measured; bounty and prices should be tuned together in income minutes (balance.md section 4). |
| D12 | Map control reward modes | Crystals plus watchtower | [Original ZC] CE has lobby options for "Mineral Shards / Tower Control / Zone Control" rewards. | Keep the spec. Note as a future option. |

## Changelog

Add one line per change: date, what changed, why, and who decided.

- 2026-11-28: Added Noah's full ZC4/CE research brief to research-notes.md with its H/M/L confidence tags; added open decisions D13 to D17. Spec stays the baseline.
- 2026-11-28: First version of the guide written from research and the spec. Open decisions D1 to D12 recorded. (Guide author, at Noah's request.)
