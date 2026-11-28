# Visual style guide

Visual appeal is one of the project's two standing priorities. This doc sets the look and, just as important, the limits that keep the look readable. Tags are explained in [../DESIGN.md](../DESIGN.md).

## Principles

1. **Hierarchy by importance.** [Researched, Riot "Clarity in League"] How much attention a thing grabs should match how much it matters to play. "If everything is drawing attention, nothing will" [Researched, Game Developer].
2. **Value contrast before color.** [Researched] Units are the brightest, highest-contrast things on screen. Ground is dark and low contrast. Test: desaturate a screenshot. If you cannot instantly find the armies, the fight, and your bunkers, the contrast is wrong.
3. **Silhouette tells the role.** [Researched] Shape should say what a unit does (long barrel means long range, big means tough). Size and facing should read at a glance.
4. **Every effect earns its place.** [Researched, game feel survey] Moderate juice beats both no juice and heavy juice. Stop adding effects once an interaction communicates enough.
5. **Looks good in a still screenshot.** [Judgment] The game will be judged from screenshots and short clips. Persistent marks (trails, scorch, crystal glow) make stills read as alive.

## Overall look

> A fuller art direction guide with a recommended direction ("Night Board"), palettes and per-element specs is in [../visuals/art-direction.md](../visuals/art-direction.md). It is a proposal until Noah decides V1 in [../DESIGN.md](../DESIGN.md). The principles in this file apply either way.

**[Judgment, consistent with the build thread's chosen direction]** Neon on dark. Flat vector shapes with soft glow, on a deep blue-black ground. Think clean "tactical display" rather than realistic terrain. This is cheap to render at 800 units and scales to any screen.

### Palette tokens

Keep these as named constants in config so the whole game can be re-themed in one place.

| Token | Hex | Use |
| --- | --- | --- |
| `bg` | #0A0E14 | Outside the map, letterbox |
| `ring1` | #0F151D | Outer ring ground |
| `ring2` | #111A24 | Second ring ground (slight teal shift) |
| `ring3` | #15182A | Third ring ground (slight violet shift) |
| `ring4` | #1C1826 | Center ground (warmest and lightest) |
| `ringEdge` | #FFFFFF at 8% alpha | Ring borders |
| `fogExplored` | #000000 at 55% alpha | Explored but not visible |
| `fogUnexplored` | #000000 at 92% alpha | Never seen |
| `mineral` | #FFD54A | Mineral text, "+2" pops |
| `danger` | #FF3B3B | Nuke warning, "under attack" |
| `uiText` | #E6EDF3 | HUD text |
| `uiPanel` | #0D1117 at 85% alpha | HUD panels |

Ground gets slightly lighter and warmer toward the center **[Judgment]**, so the eye is pulled to the contested middle, and the rings read without any labels.

### Team colors

**[Researched + Judgment]** Color vision deficiency is common (roughly 1 in 12 men is the usual figure; not independently checked for this guide). Use a palette derived from the Okabe-Ito colorblind-safe set, brightened for a dark background, and never put red against green as the only difference.

| Player | Color | Hex |
| --- | --- | --- |
| Human (always) | Sky blue | #4DB3FF |
| AI 1 | Orange | #FF9F1C |
| AI 2 | Reddish purple | #E67FC0 |
| AI 3 | Yellow | #F2E24C |

Rules:

- The human is always blue, in every match. "My stuff is blue" is learned once and never relearned.
- Unit type is shown by shape, never by color, so color only has to answer "whose is it".
- Check every new screen with Chrome DevTools: Rendering panel, "Emulate vision deficiencies" (protanopia, deuteranopia, tritanopia).

## Unit shapes

**[Judgment, following the silhouette principle]** One distinct silhouette per type, filled with team color, with a thin darker outline so units separate inside a blob.

| Unit | Shape | Size (diameter, world units) | Role cue |
| --- | --- | --- | --- |
| Trooper | Small circle with a short barrel line | 1.0 | Small and many |
| Raider | Sharp triangle pointing where it moves | 1.0 | Speed, aggression |
| Brute | Rounded square, thick outline | 1.5 | Heavy, tough |
| Sniper | Diamond with a long thin barrel | 1.1 | Long range |
| Howitzer | Hexagon with a turret that rotates to its target | 2.2 | Artillery |
| Builder | Small rounded "wrench" shape with a pulsing outline | 1.2 | Utility, precious |
| Bunker | Large octagon with the ring's unit shape inside it | 5.0 | Shows what it spawns |

Show the unit shape a bunker spawns inside the bunker icon, and as a faint watermark pattern in each ring's ground. This teaches the ring-to-unit mapping with no text at all.

## Effects ("juice") and their limits

Salience order, from loudest to quietest **[Judgment, following Riot's hierarchy rule]**:

1. Nuke warning marker (pulsing red circle, countdown, siren). Must be the loudest thing on screen and on the minimap.
2. Your own bunker under attack (red edge flash on the screen side toward it, minimap ping, alert sound).
3. High-damage projectiles: Sniper tracer, Howitzer shell arc and impact ring.
4. Unit deaths.
5. Routine shots from Troopers, Raiders, Brutes.
6. Ambient: crystal glow, spawn pulses, ground watermark.

Specific effects **[Judgment, with technique from Researched sources]**:

| Effect | Spec |
| --- | --- |
| Hit flash | Target flashes white for 50 ms. |
| Counter hit | Small extra spark in the attacker's color, so counters are visible. |
| Death | Burst of 6 to 10 particles in team color, 300 to 500 ms, plus a faint scorch mark that fades over 10 s. |
| Kill reward | Gold "+N" rises 1.5 units and fades over 0.8 s. Merge pops that overlap within 100 ms into one larger number. |
| Spawn | Thin expanding ring at the bunker. Dimmed when the bunker is paused at supply cap. |
| Orders | Move: blue expanding circle at the click. Attack-move: red. Rally: dashed line from bunkers to the rally flag while bunkers are selected. |
| Screen shake | Only for nukes and for losing your own bunker. Eased offset that decays to zero (out-cubic), not random jitter. Option to turn it off. |
| Slow | Brutes' targets get a blue ice tint and a short trail. |
| Health bars | Units only when damaged. Bunkers always. Your bar is blue, enemies' bars are their team color. |

Performance budget **[Judgment]**: particles and floating text come from pools, capped at 2,000 particles and 64 floating texts. When the cap is hit, drop the lowest-salience effects first. At 800 units, routine shot effects can be simplified (short lines instead of projectiles) before anything else is cut.

## Sound

**[Judgment]** Generated in the browser (build thread's choice).

- Throttle by type: at most a few instances of the same sound per 100 ms, so a 200-unit fight sounds like a roar, not a buzz.
- Small random pitch variation (plus or minus 5%) to avoid machine-gun repetition.
- Pan by screen position and lower volume by distance from the camera.
- Priority order matches the visual salience order. Nuke siren and "under attack" always play.
- Mineral pickups and kill bounties use one pleasant "coin" tick, aggregated when many happen at once.

## HUD

**[Spec]** Minimap bottom left. Selection panel bottom center. Minerals and supply top right. Upgrade menu with hotkeys and costs.

**[Judgment]**

- Every button shows its hotkey in a corner and its cost. Unaffordable items stay visible but dimmed, with the shortfall on hover ("Need 120 more").
- The supply number turns orange near the cap and red at the cap, with a tooltip saying production is paused.
- Minimap draws the rings in their ground colors, your units in blue, nuke warnings as large red circles, and pings for attacks on your bunkers.
- Text is short. No sentence in the HUD should need more than one glance.
