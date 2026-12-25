# Player settings

One screen for everything a player can adjust, opened from the top bar of the main menu or, during a match, from the menu on Esc. Changes apply and save at once. A new player never has to open it, so **a default must be right for a first match**.

The defaults are the original's controls and layout. Settings only change how one player sees and controls the game, never the rules, so they are safe in online matches.

## Add a setting

Declare it in `src/settings/list.ts`:

```ts
export const edgeScroll = toggle({
  id: 'edgeScroll', section: 'camera', label: 'Move the camera at the screen edges', default: true,
});
```

That is all. It gets a row on its page, is saved, and can be reset. There are three kinds: `toggle`, `slider` and `choice`. Read `edgeScroll.value`, or `edgeScroll.watch((on) => ...)` to follow changes (it also runs once right away). A page (`section`) appears as soon as it has a row.

Something that already keeps its own value, such as volume, adds a row in `src/settings/rows.ts` instead and draws its own control there.

Rules:

- Label with what the player gets, not how it works. One short hint, only if the label is not enough.
- Never reuse or rename an `id`: it is the name in the player's storage. Only changed values are stored, so a better default reaches everyone who left it alone.
- `src/sim` must not import settings.

## Interface size

The whole HUD is one box, scaled by `--ui` (`src/settings/uiScale.ts`). Automatic picks 90% in small laptop windows, 100% normally, 125% and 150% on big monitors. A chosen size shrinks until the console fits.

Inside the HUD, use `cqw` and `cqh` instead of `vw` and `vh`, and `@container hud (...)` instead of `@media (...)`. In code, divide screen pixels by `uiScale()`.

## Hotkeys

Every key and what it does is listed in `src/settings/keys.ts`, with the original's keys as defaults. A new button on the command card needs a line in `ACTIONS` there with the place it appears. Texts must ask for the current key: `kbd('attack')`, `withKeys('Press {attack}')` or `keyLabel(keyFor('attack'))`, never a fixed letter.

- Two actions may share a key only if they never work in the same place. Taking a key from another action gives that one the old key, so no action ever ends up without a key.
- Esc and the F keys are fixed.
- Digits work on keyboards that need Shift for them (French), and on keyboards without Latin letters keys go by position (Russian, Greek, Hebrew). These are covered by unit tests, not tried on real keyboards.

## Color-blind friendly player colors

`safeColors` and `safeNames` in `MODES` (`src/config.ts`). One set for all three kinds of color blindness, found by a search for the largest smallest difference between players of different teams, as seen by each kind. Names follow the colors, so a message never calls a yellow player Jade.

Closest two players of different teams (OKLab distance x 100, higher is easier to tell apart; full-strength simulation after Machado and others, 2009):

| Seen with | Standard, teams | Friendly, teams | Standard, free for all | Friendly, free for all |
| --- | --- | --- | --- | --- |
| Full color vision | 11.6 | 22.4 | 21.0 | 25.9 |
| Protanopia | 4.2 | 17.4 | 12.7 | 22.5 |
| Deuteranopia | 2.4 | 17.6 | 8.5 | 24.9 |
| Tritanopia | 2.3 | 17.4 | 14.1 | 19.8 |

`tests/settings.test.ts` keeps this true. It is a simulation: no color-blind player has tried it yet.

## Checking a change

`node tools/settings-e2e.cjs http://localhost:5199/ [folder for screenshots]` drives the screen in a real browser.
