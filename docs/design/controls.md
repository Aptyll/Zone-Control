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

## Selecting

What the mouse touches is decided in one place, `src/input/pick.ts`, for selecting, orders, marks and hover cards alike.

- **The picture counts, not the feet.** Our camera is tilted, so a soldier's head is well above the spot it stands on, and a click there used to miss. A body now reaches from its boots to its health bar, and a building from its front wall to its roof. Each renderer says how high things reach (`unitRise`, `roofRise`).
- **It lights up before you click.** `Game.pointed` is what the next click would hit: a thin ring in green for something to select, in red for an enemy. The mouse turns into a crosshair as well once somebody is selected who can attack it. Soldiers in a box light up while it is drawn. The same code picks both, so the mark never lies.
- **The mouse says what a click does.** Green arrowheads send someone there, a red crosshair attacks. They are the same shapes as the marks an order leaves (`strokeOrder`). At an edge of the screen the arrow points where the camera goes. How it looks: [hud.md](../visuals/hud.md#the-mouse-pointer).
- **A press selects**, not the release, which is about a tenth of a second sooner. With Shift it waits for the release, because it may be the start of a box.
- **Nothing is lost by accident.** A click or a box on bare ground keeps the selection, as in StarCraft II (from memory, no written source found). New players click twice after A, and the second click used to drop their army.
- Shift + click adds or takes away. Double-click or Ctrl + click (Cmd on a Mac) takes everyone of that type in view, with Shift as well it adds them.
- In the console a click on a kind of soldier keeps only that kind, Shift + click takes it out. The same goes for buildings.
- An enemy's building out of sight takes orders like one in sight ([as it was last seen](../visuals/arena.md#fog-of-war)). If it has fallen since, the army still goes there and fights what it meets, so an order never tells what the fog hides.
- A right-click may miss an enemy a little and still means it. A + click has to hit, because the ground next to an enemy is the usual target there: before, an army sent into a fight this way often chased one soldier. The numbers are `CONTROLS.reach`.
- A box takes soldiers, or else Builders, or else buildings, so a Builder is not dragged into a fight.

### Looking at somebody else's

A left-click on an enemy's or the partner's soldier or building shows its numbers in the console, upgrades included, as in StarCraft II ([hud.md](../visuals/hud.md#the-selection-panel)). Before, the click did nothing, and the only way to learn that an enemy had better weapons was to lose to them.

- **Your own selection stays**, and the next order still goes to it. In StarCraft II the enemy takes its place, so a click into a fight costs a new player their army. **[Ours]**
- The look ends with the next click, selection, group key, order or Esc. The first Esc ends it, only the next one opens the menu.
- The marks say what is what: a full ring in red for the enemy you look at, in green for the partner's (`Game.markOf`).
- Only what the player sees counts: nothing in the fog, no remembered buildings, no dots from a sensor tower (`Game.inSight`). What a soldier was told to do and who is inside a bunker stays secret.
- When the soldier falls, the next one of its kind close by takes over (`CONTROLS.lookOn`). Soldiers fall every second or two in a fight, too fast to read anything.

## Groups and jumping

1 to 5 fill themselves: army, bunkers, Builder, upgrades, Howitzers. The original's script does the same with the same numbers and never touches 6 to 0 (read from the map file, 2026-12-25), so those five are the player's own, with StarCraft II's keys:

| | |
| --- | --- |
| Ctrl + 6 (Cmd on a Mac) | The selection becomes group 6. Its tab appears above the others |
| Shift + 6 | Adds the selection to it |
| 6, or a click on its tab | Selects it. An empty group keeps the selection and says how to fill it; the same goes for 1 to 5 |
| 6 twice | Also shows where it is |

- **Jumping goes to where most of a group stands** (`places` in `src/input/groups.ts`), as wide as the camera sees. The average of everybody, which we used before, is often the empty ground between two armies.
- **A look at a fight shows both sides** (`toFight`): the camera goes half the way on to whom the group shoots at. The first attack of a test player was on a bunker that stood behind the console, and later "again and again I must move the map because of that".
- **Who is under fire counts ten times.** So 2 twice goes to the bunker that is being attacked, which is what a red tab promises, but one lost straggler does not pull the camera away from the army.
- **Space goes where the player is needed first**, like StarCraft II's Space goes to the latest alert: to news about a place that the player has not seen since, trouble before good news, then the newest. The message shows the key, so Space never does something else by surprise, and pressing it again goes to the next place. Without such news it shows the selection. Places that come into view are done, and trouble that nobody has looked at stays on the screen twice as long. Code: `News.call` in `src/ui/news.ts`. In a [replay](replays.md) Space plays and stops. A click on the message does nothing, because the messages lie over the battlefield and a click there may be an order.
- **Once more goes on to the next place.** 2 2 2 steps through the bunkers, Space does the same slowly for whatever is selected, and without a selection for the bunkers. After a pause it starts again with the first place, so 1 twice always means the same thing.
- **The picture in the console shows where they are.** A click on it, or Ctrl + F, takes the camera to whoever is selected, or to the enemy the player looks at. Both are [StarCraft II's](https://gamingqna.blogspot.com/2011/12/is-it-possible-to-relocate-camera-to.html), and Ctrl + F works while news is waiting for Space. With several kinds or buildings a click on a picture still keeps only that one, and the next click then shows it. In StarCraft II the camera [stays with them](https://starcraft.fandom.com/wiki/Hotkey) for as long as Ctrl + F is held; ours only goes there. Code: `Input.find`.
- Tab goes through the kinds in a mixed selection, Shift + Tab goes back.
- Ctrl + 1 to 5 only says that those groups fill themselves. Whether the original lets players overwrite them is not known; a 1 that is no longer the whole army would confuse new players, and the texts and tips count on it.
- StarCraft II's Alt + number, which also takes the soldiers out of their other groups, is missing, because Alt is for signals here.
- A group is a list in this browser, not part of the match: orders name the soldiers they are for. It holds soldiers or buildings, never both, like the selection. The dead leave it at every step, because their numbers are given to new soldiers later.
- `Input.group` answers the key and the tab alike.
- F2, StarCraft II's key for the whole army, does the same as 1 (`SECOND` in `src/settings/keys.ts`).

## Orders that wait for a target

`Input.mode`. Move (M), Attack (A), Patrol (P), Rally (Y), Load, Repair, Nuke and the buildings all wait for a left-click. While one waits, its button stays lit, the mouse changes and a line at the top says what to click.

It ends when the order is given, with Esc or a right-click, when something else is selected, when another order is given, and when nobody is left who could carry it out. With Shift held it stays for the next target and ends when Shift is let go, so the next click is never an order by accident.

Move, attack, patrol, rally and nukes can be aimed on the minimap too. The mark of the order then shows there as well, because that is where the player looks; before, a right-click on the minimap changed nothing on the screen. With the other orders a click on the minimap moves the camera, so a Builder can be sent to a place out of sight.

A right-click after M or Y still goes there: someone who found the button and then remembers the right-click means the same thing.

To add one: a kind in `Mode`, who it needs in `NEEDS`, a case in `give`, a line in `Hud.onModeChange`, and `...this.aim({ kind })` on its button in `card.ts`.

## Placing buildings

`Game.placement` works out the preview and `World.placementError` says why a place is no good. A click builds exactly where the preview stands, because both ask the same function.

- **The preview settles where the building fits** (`src/input/place.ts`). A bunker has to keep inside one tile, so it refused 48% of the mouse positions on a free tile, with a text about tiles that a new player cannot make sense of. Now it slides to the nearest free place, as long as the mouse stays on the building: a free tile takes a bunker wherever the mouse is on it, and Supply Caches line up side by side. Where the building fits right under the mouse, it stands right there, so nobody loses precision. At the edge of the map it stays on the board. The rules did not change: every place it finds was allowed before. Share of the whole map where a bunker is green: 44% before, 89% now.
- **The preview is the building itself**, see-through, green or red, and the tile it would take lights up in the player's color ([arena.md](../visuals/arena.md#answers-to-the-player)). After the click it stays there in the team color until the Builder comes. Before, it was a flat square with a circle, and nobody could see what they were about to get.
- **The preview gives nothing away.** It knows only what the player knows: buildings of the own team, and enemy buildings once seen. Before, it also turned red over enemy buildings that had never been seen, with another text than on the empty ground around them, so sweeping a bunker over the dark map found every enemy base. Now both say "You have not explored this area". A Builder who arrives and finds something there stops, the game says why, and the money comes back. As far as we remember StarCraft II does the same; we found no written source.

## Planning ahead with Shift

An order with Shift waits until the ones before it are done, like in StarCraft II, where [most orders can wait](https://news.blizzard.com/en-us/article/4552955/game-guide-special-control): attack this, then that, then walk home and dig in. Or place three towers and repair the bunker, with one Builder. For somebody new it is what lets them look elsewhere; the texts mention it where it helps, and nothing needs it.

- **What can wait:** move, attack-move, patrol, attacks on one target, going into a bunker, Hold and Deploy, and for a Builder every building and repair. Stop, Surge, Load, Unload and nukes happen at once.
- Whoever has nothing to do starts right away. A repair that a Builder began by itself counts as nothing to do.
- **An order without Shift replaces the whole plan.** When that takes a Builder off a building, or drops others it was going to build, the game says how to go on and how to have both. New players do this by accident.
- Hold, Deploy and going into a bunker come last. Another order after them is refused with the reason.
- What has become impossible is skipped: a target that died, a place that was taken, a bunker that is full.
- A building is paid when it is ordered. The money comes back for everything that is not placed yet, and counts when the player moves it. Whether StarCraft II takes it then or later we could not find out.
- Planned places are kept free for the own team. What an enemy Builder has in mind is never in the way: whoever arrives first builds.
- With several Builders selected, each building goes to the one with the fewest jobs, and of those to the nearest, counted from the end of its way.
- At most 16 orders in a row (`MAX_ORDERS`). StarCraft II has a limit too; ours is our own number. Rally points keep the original's 5.
- A rally on one of the team's own units makes new soldiers follow it, as in the original ([rules](original-reference.md#orders)). The line ends at the unit, with a ring around it, and moves along. Only a click right on the unit counts (`CONTROLS.reach.exact`), because followers do not fight, and whoever clicks the ground beside an army means the ground.
- **The plan is drawn while Shift is down** (`src/render/plans.ts`, look: [arena.md](../visuals/arena.md#answers-to-the-player)), for everybody selected, so it costs no room at other times. A selected Builder always shows the way to its places. Targets that the player cannot see are left out.
- With Shift most browsers turn the wheel into sideways scrolling. We zoom anyway, because a long plan needs a view from above.

In the simulation a plan is `Unit.path`, a list of `Step`s. `World.give` starts or appends one, `begin` starts a step, and `goOn` goes to the next one whenever an order ends. To let another order wait: a kind of `Step`, a case in `begin` and one in `route` (`src/input/route.ts`), which is what gets drawn.

## Signals to a partner

StarCraft II's pings, with its keys, for the team modes. Nothing of this is there while nobody would see a signal.

| | |
| --- | --- |
| Alt and a left-click, on the map or the minimap | Says what fits the spot: attack an enemy, defend something of the team, otherwise look here |
| Alt and the button held, then dragged | Up: attack. Left: defend. Right: on my way. Down: pull back |
| Alt+G, or a badge above the minimap | The next left-click gives the signal |
| A click on a badge at the edge of the screen | The camera goes to that signal |

A signal is a `Command`, so it reaches the partner and the computer players in every browser at the same step ([online.md](online.md)). A click beside a building means the building, but only one that is on the player's map, so a signal never gives away what the fog hides. At most four in eight seconds (`SIGNAL` in `src/config.ts`). Muting a player in the chat also hides their signals. The tutorial has a lesson about them, and a tip repeats it when the first enemy bunker is found. On a Mac the texts say Option, the name on that key (`ALT` in `src/settings/keys.ts`). What a computer partner does with one: [ai.md](ai.md#a-persons-partner). Code: `src/team/`.

## Sharing control

In an online match the Esc menu has "Share control with" the partner, off at first. Switched on, the partner can select that army and give it orders too; the player still can as well. `-c` in the chat does the same, which is what the original's players type.

- `Game.mine` is what the player leads: their own army, and that of a partner who left. `Game.may` also covers a partner who shares control. Use `mine` for counts, tabs, notices and prices, `may` for what can be selected and ordered.
- The orders a partner may give are `SHARED_ORDERS` (`src/sim/entities.ts`): nothing that costs minerals or gives something up. The simulation, the server and the order buttons all follow it.
- A box around both armies takes the own one, as in Warcraft III. The console names the owner of what is selected, and no tab lights up for it.
- When a seat of the team changes hands, sharing ends, because it was meant for whoever sat there.

## Camera

`src/render/camera.ts`; its numbers and those of the mouse are `CONTROLS` in `src/config.ts`.

- **The middle is above the console.** `cam.look(x, y)` puts a place in the middle of what the player can see, `cam.visible()` is that part of the world, and the minimap's frame shows it. Use them for everything about what the player sees. `cam.bounds()` also covers what lies behind the console and is for drawing.
- **A bigger window shows the same ground, larger** (from 720 pixels high upwards). Before, a big monitor started with twice as much ground and tiny soldiers. StarCraft II works this way too. Zooming out still shows the whole board.
- **The wheel zooms smoothly** toward the mouse, 15% a notch. `wheelNotches` turns what each system reports into notches: a trackpad sends dozens of small events where a mouse sends one, and used to jump all the way in or out. It works over the console as well. Page Up and Page Down zoom without a wheel, as in StarCraft II.
- **The middle mouse button holds on to the ground.** StarCraft II moves the camera the other way by default and can turn that around; it also freezes the mouse pointer, which a web page can only do with a warning on the screen. With a pointer that moves, holding the ground is what every map on the web does.
- **The screen edges scroll** within 14 pixels, or 3 in fullscreen, where the mouse stops at the edge by itself. Over the console it is always 3: the orders and the unit display stand on the lower edge, and somebody who presses one of them does not want to look elsewhere. In a window the mouse easily slips out at the top, where the browser's tabs are, so the camera rolls on for a moment.
- **The board stays on the screen.** At most a fifth of the view may lie beyond its edge, which is enough to bring every tile out from under the scoreboard.
- Arrow keys and edges move by window widths per second, so every screen crosses the board equally fast.
- **StarCraft II's keys for looking elsewhere** without losing the selection: Backspace shows the bunkers one after the other, the one under fire first. Ctrl + F5 to F8 keep the place the player sees, F5 to F8 go back there. Shift works like Ctrl for these, because a Mac wants Ctrl and the F keys for itself. The places last for one match and keep no zoom.

## Keeping the browser out

`src/input/browser.ts`. The browser has shortcuts right next to ours, and Ctrl and Alt are held a lot here. Tried with real key presses in a real Chrome window (Linux, 2026-12-25): F5 and the thumb button of the mouse ended the match at once, Ctrl + W closed it, and 15 other keys, such as Ctrl + F, Ctrl + D, F6 or F10, took the keyboard away, so the match did not hear the next hotkey.

- **During a match every key belongs to it**, except F11, F12 and the other developer tools, copying, the size of the page, and loading it again. A key the game has no use for then does nothing. In the menus the browser's keys work as everywhere.
- **F10 and Pause open and close the menu** like Esc, because StarCraft II's hands [go there](https://starcraft.fandom.com/wiki/Hotkey).
- **What a page may not block asks first**: closing the tab, loading again, going back. The browser chooses the words. It asks under the same condition as our own menu does (`Game.atStake`): online always, alone after a minute, and never once the match is decided. Links with `?autostart` never ask.
- Ctrl + T and Ctrl + N open a tab or a window next to the match, which loses nothing. In full screen Chrome gives us these keys and Ctrl + W too, so there nothing happens at all.
- **Firefox opens its own menu on Shift + right-click** without asking the page, [on purpose](https://bugzilla.mozilla.org/show_bug.cgi?id=1759303), and the next click only closes it. The first order still counts, but nobody can plan a way like that. The game says so the first three times and names the other way: M, then Shift + click. A player can also turn it off in Firefox itself: `about:config`, `dom.event.contextmenu.shift_suppresses_event`, false.
- Keys count as held by their place on the keyboard, and letting go of Cmd lets go of all of them, because a Mac does not report the others. Before, the camera could go on scrolling by itself.

## Testing

`node tools/controls-e2e.cjs <url> [part ...]` plays with real mouse and key events in a browser and checks what each control does. The part `speed` fails when an answer takes more than one frame, and `signals` plays with a partner. `names` gives everybody a name of 16 wide letters, and `fits` looks for words that are cut or touch each other, in eight windows. Its key presses never reach the browser's own shortcuts: `tools/real-keys.cjs` sends real ones to a window on a virtual screen. `node tools/hotkeys.cjs` presses every key once.

`node tools/online-e2e.cjs` plays one online match with two browsers as partners: signals and shared control.

`node tools/other-controls.mjs firefox|webkit <url>` plays with real mouse and keys in Firefox and in the engine of Safari, and checks what browsers do differently. It found that the camera ran on to the end of the map when the mouse left the window: both tell the page's root element that the mouse is gone, but not the document. Our check in Chromium had missed it, because it made up that event instead of moving the mouse out.

Not checked yet: a real Mac (Safari itself, its wheel and trackpad, Cmd), real trackpads, Alt in a browser on Windows (we keep it from opening the browser's menu), and what real players say. Some Linux desktops use Alt and a click to move windows; there the badges above the minimap do the same.
