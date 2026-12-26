/**
 * What the HUD shows right now, as class names on `#hud`, for rules like "while the settings are open, the console is
 * hidden". In CSS alone that would be `#hud:has(...)`, but then every number that changes anywhere in the HUD makes the
 * browser work out the style of all of it again: 2 to 6 ms, several times per frame. tests/shows.test.ts keeps it out.
 */
const SHOWS: Record<string, string> = {
  'no-pick': ':scope > #selpanel.hidden',
  'has-screen': ':scope > #overlay.screen',
  'has-ask': '#hint:not(.hidden), #modebar:not(.hidden)',
  'has-crate': ':scope > .crate-layer',
  'has-netbar': '#netbar:not([hidden])',
  'has-upgrades': ":scope > #cmdcard[data-view='upgrades']",
  'has-settings': ':scope > #settings:not([inert])',
  'has-menu': ':scope > #menu:not([hidden])',
  'has-keys': ':scope > #match-menu:not([hidden]) > .controls',
  'has-live': ':scope > #match-menu.live:not([hidden])',
};

/** Keeps the class names up to date. They follow a change before the browser draws the next picture. */
export function watchShows(hud: HTMLElement): void {
  const update = () => {
    for (const [name, what] of Object.entries(SHOWS)) {
      const on = hud.querySelector(what) !== null;
      if (hud.classList.contains(name) !== on) hud.classList.toggle(name, on);
    }
  };
  new MutationObserver(update).observe(hud, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden', 'inert', 'data-view'] });
  update();
}
