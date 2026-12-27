# Hosting

https://aptyll.github.io/Zone-Control/ is the landing page and https://aptyll.github.io/Zone-Control/play the game, on GitHub Pages (Noah's choice, 2026-12-24). `.github/workflows/deploy.yml` tests, builds and publishes every push to `main`. A failing test or build leaves the last good version up.

- **Pages source should be "GitHub Actions"** (Settings, Pages). With "Deploy from a branch", GitHub also publishes the unbuilt source, which cannot run. The workflow cancels that, and if a visitor still lands on it, `index.html` and `play.html` say a new version is going up and reload by themselves.
- **Two pages, `index.html` and `play.html`.** The game used to be at the first address, so everything with something after a `?` goes on from there to `/play`: old invites, `?bench` and the test switches. Details: [visuals/landing.md](visuals/landing.md#addresses).
- **Everything lives under `/Zone-Control/`.** Addresses in code must be relative. For files in `public/forge` use `forgeUrl` (`src/render/three/forge/files.ts`), which also adds the art's fingerprint so browsers never mix old and new files.
- **Pages cannot run a server.** The match server and error reports need another address, given at build time.
- **Limits:** about 100 GB of downloads a month (a soft limit). A first visit is about 12 MB, so roughly 8,000 first visits. Not for commercial online services, so check the terms before charging money.
- The page asks search engines not to list it (`noindex` in `index.html` and `play.html`). Remove both lines at launch.

## Loading

1. The landing page downloads the game's code and the picture of the loading screen ahead while the visitor reads. `play.html` holds the [loading screen](design/menus.md#the-loading-screen) inline, so it shows before any script.
2. The start screen comes up as soon as the code is here, while the art downloads behind it.
3. A match waits (clock stopped, `Game.waiting`) for `view.ready`: soldier models and their small textures, about 3.3 MB. It also waits up to 4 seconds more for the effects to load and be drawn once (`ThreeView.warm`), so the first nuke does not stutter. After 10 seconds the player may start with simple shapes.
4. Then effects and the Howitzer, then close-up textures, during play.

The build packs the models (`tools/pack-models.ts`), 6.9 MB to 2.3 MB. The files in `public/` stay as Blender wrote them.

## Errors players hit

`src/report.ts` catches errors. If frames keep failing, the player gets a screen with a reload button and one that copies the report. To receive reports without asking, set `VITE_ERROR_URL` on the build step to something that accepts a POST; at most five are sent per visit, with the error, the build, the browser and the match time, and nothing that identifies the player.

## Browsers

Recent Chrome, Edge, Firefox or Safari on a computer. Day to day we test in Chromium. On 2026-12-25 the menus, the profile, a match, the menu on Esc and the end screen looked the same in Firefox 162 and in WebKit 2.52, the engine of Safari, both on Linux without a graphics card. Not tried yet: a real Mac or iPhone, and how fast it runs there. The controls were played through in both with real mouse and keys (`tools/other-controls.mjs`). To look again: `tools/other-browsers.sh` once to install them, then `tools/other-browsers.mjs`. Phones get a note that a mouse and keyboard are needed.

## Name

Centerfall, picked by Noah on 2026-12-24. The name, title and tagline are in `src/brand.ts`. The repository and address still say Zone-Control; renaming the repository would break the address, so ask Noah first.
