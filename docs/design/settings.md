# Player settings

One screen for everything a player can adjust, opened from the top bar of the main menu or, during a match, from the menu on Esc. Changes apply and save at once. A new player never has to open it, so **a default must be right for a first match**.

The screen is a drawer on the left. The match, or the camp behind the main menu, stays in view beside it, so **the player sees what a change does while choosing**. During a match the picture moves over for the drawer (`cam.aside`), so what the player looked at stays in the middle of the free part.

It is made of the same [slabs and steel](../visuals/hud.md#slabs) as the console of the match. Its name, its pages and the way out stand in one line, like in the picture of the controls, and it keeps its size on every page. "Reset this page" comes up beside "Done" once something on the page was changed. Both are small, because the settings are what somebody came for. A page that goes on below runs out into the plate at its lower edge. During a match the board beside it is a little darker, less than behind the menu, so colors and sizes can still be judged.

The defaults are the original's controls and layout. Settings only change how one player sees and controls the game, never the rules, so they are safe in online matches.

## Add a setting

Declare it in `src/settings/list.ts`:

```ts
export const edgeScroll = toggle({
  id: 'edgeScroll', section: 'game', label: 'Move the camera at the screen edges', default: true,
});
```

That is all. It gets a row on its page, is saved, and once changed it has a small button that takes it back. There are three kinds: `toggle`, `slider` and `choice`. Read `edgeScroll.value`, or `edgeScroll.watch((on) => ...)` to follow changes (it also runs once right away). A page (`section`) appears as soon as it has a row.

Something that already keeps its own value, such as volume, adds a row in `src/settings/rows.ts` instead and draws its own control there.

Rules:

- Label with what the player gets, not how it works. One short hint, only if the label is not enough.
- A choice that is quicker to see than to read gets a small picture on each option, drawn in `src/settings/pictures.ts`: interface size and health bars have them. Build it from what the match shows, the signs of `src/ui/icons.ts` (`drawing`) and the colors of the board: the soldiers of the health bars were two people from an office at first, and a hurt one had a green bar. The screens of the interface size have the minimap, the unit display and the orders in the proportions of a real match.
- Never reuse or rename an `id`: it is the name in the player's storage. Only changed values are stored, so a better default reaches everyone who left it alone.
- `src/sim` must not import settings.

## Interface size

The whole HUD is one box, scaled by `--ui` (`src/settings/uiScale.ts`). Automatic picks 100% in windows from 900 pixels of height on, and 125% and 150% on big monitors. On laptops it follows the height of the window, in steps of 5% down to 85%: at full size the console took more than a third of a 730 pixel high window, and a fight behind it cannot be seen. A chosen size shrinks until the console fits.

Inside the HUD, use `cqw` and `cqh` instead of `vw` and `vh`, and `@container hud (...)` instead of `@media (...)`. In code, divide screen pixels by `uiScale()`.

## Hotkeys

Each group is one board of keys, and every order has the steel sign of its button beside its name (`actionSign` in `src/ui/icons.ts`), so it can be found by looking.

Every key and what it does is listed in `src/settings/keys.ts`, with the original's keys as defaults. A new button on the command card needs a line in `ACTIONS` there with the place it appears. Texts must ask for the current key: `kbd('attack')`, `withKeys('Press {attack}')` or `keyLabel(keyFor('attack'))`, never a fixed letter.

- **Two sets to start from, as in StarCraft II**: Standard, the original's keys, and Grid, where the key of an order is where its button is on the command card (Q to T, A to G, Z to B). Most of the original's own orders were there already, so Grid only moves nine: Move, Stop, Hold, Patrol, Attack, Rally, Howitzer, Second Builder and the nuke (`GRID` in `keys.ts`). When a button moves on the card, move its key there too; `tools/settings-e2e.cjs` compares them. The camera and the groups keep the player's own keys.
- Two actions may share a key only if they never work in the same place. Taking a key from another action gives that one the old key, so no action ever ends up without a key.
- Esc, Enter, F1 (help), F3 (frame rate), F11 and F12 (the browser's) are fixed. Every other key can be given away, the remaining F keys too: during a match the browser does not get them ([controls.md](controls.md#keeping-the-browser-out)).
- Digits work on keyboards that need Shift for them (French), and on keyboards without Latin letters keys go by position (Russian, Greek, Hebrew, Korean), also while Chinese or Japanese is being typed. These are covered by unit tests, not tried on real keyboards.

## Player colors

`colors` and `names` in `MODES` (`src/config.ts`). In team matches **two partners always look more like each other than like any enemy**, in both sets below. So four colors tell the teams apart: blue, red, yellow, green. The first player of each team has the same color as in free for all.

Until 2026-12-25 only the hues said so: Amber and Olive, who are enemies, looked more alike (11.6 on the scale below) than Crimson and Rose, who are partners (15.6), and Copper looked like Crimson. Now partners are 10.8 to 15.3 apart and enemies at least 17.8. The four partner shades came from a search, then from looking at eight armies side by side at three distances.

You and your partner are 15.1 apart, because telling your own soldiers from your partner's matters more than for any other pair.

## Color-blind friendly player colors

`safeColors` and `safeNames` in `MODES` (`src/config.ts`). One set for all three kinds of color blindness, found by a search for the largest smallest difference between players of different teams, as seen by each kind. Names follow the colors, so a message never calls a yellow player Jade.

Closest two players of different teams (OKLab distance x 100, higher is easier to tell apart; full-strength simulation after Machado and others, 2009):

| Seen with | Standard, teams | Friendly, teams | Standard, free for all | Friendly, free for all |
| --- | --- | --- | --- | --- |
| Full color vision | 17.8 | 22.4 | 21.0 | 25.9 |
| Protanopia | 4.8 | 17.4 | 12.7 | 22.5 |
| Deuteranopia | 3.5 | 17.6 | 8.5 | 24.9 |
| Tritanopia | 4.1 | 17.4 | 14.1 | 19.8 |

`tests/settings.test.ts` keeps this true. It is a simulation: no color-blind player has tried it yet.

## Checking a change

`node tools/settings-e2e.cjs http://localhost:5199/ [folder for screenshots]` drives the screen in a real browser.
