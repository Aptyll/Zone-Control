# Centerfall: notes for agents

Centerfall (called Zone Control until 2026-12-24; the repository and web address keep the old name) is a top-down browser RTS (TypeScript, Vite, three.js for the world, HTML for the HUD, Canvas 2D kept as a fallback renderer). One human with an AI partner against three AI pairs (2v2v2v2, the default), or alone against three AIs (free for all); both live in `MODES`. Bunkers spawn units for free; kills pay minerals; destroy every enemy bunker to win.

## Read before you change gameplay, balance, visuals, UI, or AI

**[docs/DESIGN.md](docs/DESIGN.md)** is the living design guide. It holds the design pillars, the balance model and targets, the visual style guide, the new-player onboarding plan, the AI design, the headless balance testing method, and the open decisions that are waiting on Noah.

Short version of the rules it sets:

1. **The original game is the baseline.** Noah, 2026-12-24: "as similar to the original sc2 arcade game zone control as possible". Its rules and numbers are in `docs/design/original-reference.md`. Never deviate from them, or add to them, without asking Noah first. Copy rules and numbers only, never art, names or code. His older build spec still covers what the original does not (AI, performance, done criteria).
2. **All tuning lives in one config file** (`src/config.ts` in the game branch). No magic numbers in systems code.
3. **New players and visuals come first.** These are the project's standing priorities. Every feature should be understandable without reading text, and should look good in a still screenshot.
4. **Change balance with evidence.** A gameplay number that matches the original needs Noah's OK first. Run the headless AI-vs-AI runner before and after a balance change (method in `docs/design/balance-testing.md`) and put the numbers in your PR.
5. **Keep the guide alive.** If you make a design decision, learn something from a playtest, or Noah answers an open question, update the relevant doc in the same PR and add a line to the changelog at the bottom of `docs/DESIGN.md`.

## Rendering

The world is drawn by the three.js renderer in `src/render/three/` (default) or the Canvas 2D renderer in `src/render/renderer.ts` (`?renderer=2d`, and automatic on machines without GPU-accelerated WebGL2, which includes most headless test containers; use `?renderer=three` there to see the real look). Both sit behind `WorldView` in `src/render/view.ts`, and the simulation imports neither.

- The normal look is "Light Lines" (`docs/visuals/arena.md`). Its numbers live in `src/render/three/arena/style.ts`, unit model numbers in `src/render/three/forge/units/style.ts`, combat effects in `src/render/three/combat/style.ts` (guide: `docs/visuals/combat-effects.md`), skins in `src/render/three/forge/skins/finishes.ts` (guide: `docs/visuals/skins.md`), units shown large in menus in `src/render/three/studio/style.ts` (guide: `docs/visuals/studio.md`), what stands around the board behind the main menu in `src/render/three/backgrounds/style.ts` (guide: `docs/visuals/backgrounds.md`), and shared sizes in `src/render/three/style.ts`. Do not put style numbers anywhere else.
- A new world object must be added to both renderers. A new text or dashed-line overlay only needs adding to `Renderer`, because the three.js view reuses those passes.
- Never create one three.js object per unit. Add instances to an existing layer (see `layers.ts`).
- Read `docs/visuals/rendering-tech.md` first.

## Online play

Every browser in an online match runs the simulation itself, so `src/sim` must compute the same bits everywhere: use `src/sim/exact.ts` instead of `Math.hypot`, `sin`, `cos`, `atan2` and `**`, take randomness only from `world.rng`, and give player orders only through `Game.act` with a `Command`. Read `docs/design/online.md` first.

## Writing style for this project

Noah prefers: no em dashes, honesty about uncertainty, stating assumptions before working, and a short reflection after finishing.
