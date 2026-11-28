# Media capture tool

`npm run capture` boots the real game in headless Chromium at 1920x1080 and writes stills, MP4s and GIFs to `capture-out/` (git ignored). Rerun it after every visual change and compare against the last set. Because the output is deterministic, two runs from the same commit and seed should give the same frames, so any difference you see came from your change.

## Requirements

- Node and the repo's dev dependencies (`npm ci`).
- Playwright with Chromium. It is not a dev dependency of the game, to keep `npm ci` light. If `require('playwright')` fails, run `npm i --no-save playwright && npx playwright install chromium`.
- `ffmpeg` on PATH (MP4 and GIF encoding).

## Usage

```
npm run capture                               # all scenes, seed 1337, about 2 to 3 minutes
npm run capture -- --only battle,end          # some scenes
npm run capture -- --seed 7 --out /tmp/media  # another seed or folder
npm run capture -- --quick                    # 3 second clips, to check the tool itself
npm run capture -- --renderer 2d              # the Canvas 2D fallback instead of three.js
```

Scenes: `start`, `opening`, `builder`, `upgrades`, `battle`, `march`, `nuke`, `end`.

## Output

| File | What it shows |
| --- | --- |
| `stills/01-start-screen.png` | The start screen over the live map |
| `stills/02-opening-base.png` | Your corner 12 seconds in, default camera |
| `stills/03-overview-armies-converging.png` | Whole map, every player's army moving to the center |
| `stills/04-builder-placing-bunker.png` | Builder selected, bunker placement ghost on a legal spot |
| `stills/05-upgrades-menu.png` | The upgrades panel open with minerals to spend |
| `stills/06-battle-center.png` | Four armies meeting in the center zone |
| `stills/07-minimap.png` | The minimap during the battle (element crop) |
| `stills/08-battle-closeup.png` | The same fight at high zoom |
| `stills/09-army-marching.png` | Your selected army in transit |
| `stills/10-end-screen-victory.png` | The real victory screen with the stats table |
| `stills/11-nuke-warning.png`, `12-nuke-blast.png`, `13-nuke-aftermath.png` | A nuke called on the center fight (frames taken from the nuke video) |
| `video/big-fight-center.mp4` | 18 s, the four-way center fight, real time |
| `video/army-march-across-rings.mp4` | 16 s, your army crossing the rings at 2x speed, camera following |
| `video/nuke-center.mp4` | 9 s, nuke launch, 3 s warning, blast and aftermath |
| `gif/*.gif` | 6 s loops cut from each MP4, shrunk until under 8 MB |

## How it works

- `scripts/capture/driver.js` is injected before the game loads. It seeds `Math.random` (only cosmetic effects use it; the simulation has its own seeded Rng) and exposes `window.__zc`.
- The tool stops the game's own requestAnimationFrame loop and calls `game.frame()` on a virtual clock, one 1/30 s step per video frame. Speed of the machine does not change the output.
- Scenarios are reached with the same commands a player or AI issues (`world.issue` attack-moves and rallies), plus scenario setup: extra finished bunkers so armies are mixed and large, minerals for the builder and upgrades shots, and destroying the enemy structures for the end screen.
- No gameplay code is touched. It only uses the `window.game` handle that `src/main.ts` already sets. If a later change renames `Game.frame`, `Game.afterStep`, `Game.stop` or `World.addStructure`, update `driver.js`.

## Known gaps

- No AI opponents yet, so the scripted armies attack-move into the center on cue rather than playing a real match. Once the AI lands, add an AI-vs-AI spectator scene.
- The nuke scene makes the human's nuke ready early (the real first nuke unlocks at 3:00) so it can land on the center fight.
- Fog of war is on, so the captures show what the human player sees. Enemy armies far from the human's units are hidden.
- HUD notices are removed by real `setTimeout` timers, so in videos they disappear sooner than they would in play. Everything drawn on the canvas follows the virtual clock.
- Audio is not recorded.
