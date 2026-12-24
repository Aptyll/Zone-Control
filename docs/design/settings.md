# Player settings

One screen for everything a player can adjust, opened from the start screen, the pause card or the gear at the top left. Changes apply and save at once. A new player never has to open it, so **a default must be right for a first match**.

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
