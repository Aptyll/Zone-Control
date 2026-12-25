# Controls

How the game answers a click or a key, which habits from StarCraft II have to work, and where the code is.

Two people have to feel at home at once: someone who has played StarCraft II for years and presses keys without looking, and someone who has never played an RTS and reads the buttons. So:

1. **The screen answers in the next frame.** Not the simulation: that runs 28 steps a second, and online an order takes 0.1 to 0.4 seconds. What can be shown at once (selection, buttons, markers, prices) is.
2. **StarCraft II habits work without reading anything.** Where our keys are free, they are StarCraft II's.
3. **Everything can be done with the mouse and the buttons alone.** A key is a faster way to press a button, never the only way.
4. **Every key can be changed** ([settings.md](settings.md)), so texts ask for the current key.

## How the console answers

`Hud.update` redraws the console ten times a second, which is enough to follow the match. Anything the player does sets `stale`, and the console then redraws in the same frame. Online, a purchase lands a moment after the click; the falling minerals trigger the same redraw. When you add something the player can switch or select, set `stale` too.

Buttons get short looks through `Marks` (`src/ui/marks.ts`), because the console may replace a button at any moment:

| Class | When |
| --- | --- |
| `pressed` | the button, or its key, or a tab, was just used |
| `flash-ok`, `flash-bad` | an upgrade was bought; something was refused |
| `aiming` | the order of this button waits for a left-click on its target |

Measured with real key presses at 60 frames a second, 2026-12-25 (from the key press to the end of the frame that shows it):

| | Before | Now |
| --- | --- | --- |
| 1: selection panel, tab and buttons | 63 ms, worst 98 | 19 ms, worst 78 (first use) |
| 4: upgrade buttons | 76 ms, worst 106 | 14 ms, worst 23 |
| Hold (H): a sign that the key worked | none | 7 ms, worst 13 |

## Orders that wait for a target

`Input.mode`. Move (M), Attack (A), Patrol (P), Rally (Y), Load, Repair, Nuke and the buildings all wait for a left-click. While one waits, its button stays lit, the cursor changes and a line at the top says what to click.

It ends when the order is given, with Esc or a right-click, when something else is selected, when another order is given, and when nobody is left who could carry it out. With Shift held it stays for the next target and ends when Shift is let go, so the next click is never an order by accident.

A right-click after M or Y still goes there: someone who found the button and then remembers the right-click means the same thing.

To add one: a kind in `Mode`, who it needs in `NEEDS`, a case in `give`, a line in `Hud.onModeChange`, and `...this.aim({ kind })` on its button in `card.ts`.

## Signals to a partner

StarCraft II's pings, with its keys, for the team modes. Nothing of this is there while nobody would see a signal.

| | |
| --- | --- |
| Alt and a left-click, on the map or the minimap | Says what fits the spot: attack an enemy, defend something of the team, otherwise look here |
| Alt and the button held, then dragged | Up: attack. Left: defend. Right: on my way. Down: pull back |
| Alt+G, or a badge above the minimap | The next left-click gives the signal |
| A click on a badge at the edge of the screen | The camera goes to that signal |

A signal is a `Command`, so it reaches the partner and the computer players in every browser at the same step ([online.md](online.md)). A click beside a building means the building, but only one the team has seen, so a signal never gives away what the fog hides. At most four in eight seconds (`SIGNAL` in `src/config.ts`). Muting a player in the chat also hides their signals. What a computer partner does with one: [ai.md](ai.md#a-persons-partner). Code: `src/team/`.

## Testing

`node tools/controls-e2e.cjs <url> [part ...]` plays with real mouse and key events in a browser and checks what each control does. The part `speed` fails when an answer takes more than one frame, and `signals` plays with a partner. `node tools/hotkeys.cjs` presses every key once.

Not checked yet: trackpads, Mac, Safari and Firefox, Alt in a browser on Windows (we stop it from opening the browser's menu, untested), and what real players say. Some Linux desktops keep Alt and click for moving windows; there the badges above the minimap do the same.
