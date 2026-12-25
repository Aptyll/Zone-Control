# HUD and screens: the Light Lines look

How the console, minimap, scoreboard and full screens look, and how to add to them. The layout follows the original game's (bottom console, minimap at bottom left with the clock above, group tabs, selection panel, 5 by 3 command grid, resources and Scoreboard button at top right). **Do not move those parts without asking Noah.** All art is our own.

## The idea

The HUD is made of the same things as the arena floor: satin gray plates, dark seams and thin inlaid lines. It is dim and still, so units and team colors stay the brightest things on screen.

**Aim for an invisible interface** (Noah, 2026-12-25). Show only what the player needs at that moment, and take away the rest: no text that good players would call redundant, no background where a number can stand on the battlefield by itself, and nothing that changes size while it is in use. The resources at the top right are the model: two pictures and two numbers, no plate, each in a slot as wide as it can get, so nothing moves when a number changes. How many nukes are ready stands on the Builder's nuke button, like in the original.

## Rules

1. **Plates.** `--plate` fill, `--seam` edge, one inner line in `--line`, 3 pixel corners. No glow, no blur, no bevels.
2. **Your color means yours.** `--you` is the player's team color, set by `hud.ts` on the HUD root. Use it only for what is active or belongs to the player: the open tab, a chosen option, your symbols, the main button.
3. **Other colors keep one meaning.** Mineral blue is a price, green is good or healthy, red is danger, yellow asks for attention (an idle builder).
4. **One main button per choice** (`.big-btn`). It has the cut corners of a bunker roof and the team color. Everything else is a quiet `.ghost-btn`.
5. **A player is an octagon** in their team color, on the scoreboard, the small boards of the menu and the end screen.
6. **Rings are tiles.** Where a ring is named, draw it as its floor tile: panel color, inlaid line, dark seam (`.ring-tile`).
7. **Form controls are ours.** Checkboxes and text fields use the well and plate colors, never the browser's look.
8. **Type.** Rajdhani for everything. Orbitron only for the logo and the Victory or Defeat title.

## Icons

- **Units** use the floor's symbol for the ring that makes them (`symbolCanvas`), so the board, bunker roof, tabs and selection panel all say the same thing.
- **Unit portraits** (`src/ui/portraits.ts`, `.portrait`) show the selected soldier, a group of one type, or what a bunker makes, 96 pixels square in the player's color. The floor symbol sits in the corner, so the picture teaches the symbol. A mixed army keeps the small symbols. How to render them: [forge-units.md](forge-units.md#portraits).
- **Commands, buildings and upgrades** are line icons in `src/ui/icons.ts`, drawn on a 24 by 24 grid with one stroke width. Add an entry to `ICONS`, then map the button in `cardIcon`.
- Every command keeps its hotkey in the corner and its name below. The icon helps you find it again; the name teaches it.

## Files

| What | Where |
| --- | --- |
| Colors, plates, console, screens | `src/style.css` (variables at the top) |
| Main menu | `src/menu/menu.css`, see [menus.md](../design/menus.md) |
| Tutorial panel | `src/tutorial/tutorial.css` |
| Icons | `src/ui/icons.ts` |
| Minimap picture | `src/render/minimap.ts` |

## Tabs in narrow windows

The tabs above the selection panel must never reach the orders panel. `fitTabs` in `hud.ts` measures them and, only when they do not fit, drops the names (still in the tooltips) and then the spacing. It measures because the width depends on counts, remapped keys and the interface size, so do not replace it with a window width.

## Checking a change

`HUD=1 node tools/arena-shot.cjs http://localhost:5199 out start help end lost army builder bunkercard upgrades`, with `MODE=teams` for four pairs and `W=1280 H=720` for a small window. The full screens tighten below 880 pixels of height and again below 700, so that the main button stays in view.
