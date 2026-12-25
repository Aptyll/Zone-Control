# Menus

Everything around a match: the main menu, choosing a match, pause, and the end screen. How they look: [../visuals/hud.md](../visuals/hud.md). What a new player should see first: [onboarding.md](onboarding.md).

## The frame

`Menu` (`src/menu/menu.ts`) is a top bar with one tab per page and the page below it. The bar holds the logo, the tabs, the player's corner and the settings. Pages that have no tab, or were opened over a match, get a Back button and their title instead. Esc always goes one page back.

Rules:

- **One big button.** Someone who has never played sees one choice, the tutorial, with a quiet way around it. Everyone else sees Play, with last time's choices already made.
- **A page is one subject**, and its tab is a word or two. Add a tab only for something players come back to often; everything else opens from a page.
- The menu is part of the scaled HUD: use `cqw`, `cqh` and `@container hud`, not `vw`, `vh` and `@media`. Check 1366x600, where a laptop's browser bars leave little height.

## Add a page

Make a file that registers itself, and import it in `src/menu/list.ts`:

```ts
import { addPage } from '../menu/pages';

addPage({
  id: 'profile', title: 'Profile',
  tab: 30, // place in the top bar; leave it out for a page that only opens from another one
  news: () => false, // optional: true puts a mark on the tab
  mount(host, { game, menu, arg }) {
    host.innerHTML = '<div class="page-col"><section class="plate"><h3>...</h3></section></div>';
    return () => {}; // optional: clean up
  },
});
```

- `menu.open(id, arg)` opens a page on top of the current one, or over a match or its end screen. `menu.back()` returns there.
- `menu.refresh()` draws the marks on the tabs and the player's corner again. `menu.redraw()` builds the open page again.
- `menu.layer((host, close) => cleanup)` covers everything with something that draws itself. Esc closes it.
- The page scrolls when it is taller than the window. `.page-col` is a centered column, `.plate` a panel. Keep other styles in a file of your own.

## Add a part to a screen

`addPart(spot, order, (host, place) => cleanup)`, low orders first:

| Spot | Where |
| --- | --- |
| `player` | The button at the top right of every page. It opens the page `profile`. About 48 pixels high |
| `home` | Beside the choices on the Play page, for people who have played before. 320 pixels wide |
| `end` | The end screen, under the result and above the buttons. `place` also has `over` and `won` |

The end screen can show twice in one match: when the player's team is out (`over: false`) and when the match is decided (`over: true`). Anything that counts a match must count it once.

## Checking a change

`node tools/menu-e2e.cjs http://localhost:5199/ [folder for screenshots]` walks through the menus in a real browser, with `W=1366 H=600` for a small window and `RENDERER=three` for the normal look.
