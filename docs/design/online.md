# Online matches

How real people play one match together. Code: `src/net/` (browser), `server/` (match server), `src/sim/exact.ts`.

## The model

Every browser runs the whole simulation. The server simulates nothing: it collects orders, stamps each with the tick it takes effect on, and sends them to everyone. The same setup and the same orders give the same match everywhere. StarCraft works this way too.

- **Why not simulate on the server?** 800 units sent to 8 players many times a second costs real bandwidth and a real server for every match. Passing orders costs almost nothing, so it fits a free hosting plan.
- **The price:** every browser knows the whole match, so a modified browser could lift the fog of war. A ranked queue will want to look at this again. Results cannot be faked as easily: orders and setup are enough to replay a match on a server and check who won.
- **The clock is the server's.** Nobody waits for a slow player. A browser that falls behind runs faster until it has caught up.

## Rules for code in `src/sim`

1. **Same bits everywhere.** Browsers may round `Math.sin`, `cos`, `atan2`, `hypot`, `pow` and `**` differently, and one different digit grows into two different matches. Use `src/sim/exact.ts`. `tests/exact.test.ts` fails otherwise.
2. **No outside input.** Randomness only from `world.rng`. No clock, no `Math.random`, nothing read from the renderer, the HUD or the window.
3. **Players act only through a `Command`** (`src/sim/world.ts`), given with `Game.act`. Calling `World.issueSomething` or changing a `Player` from the interface works alone and breaks online. A new command also needs a line in `ORDERS` in `src/net/protocol.ts`, which TypeScript will point out.
4. **The interface only reads the world.**

`npx tsx tools/sync-check.ts` prints fingerprints of two long matches. They must be identical in every engine. Last checked 2026-12-24: Node 22 (Chrome's V8), Bun 1.5 (Safari's JavaScriptCore) and Firefox 162 all agreed, on an x86 machine. ARM machines (phones, newer Macs) are not checked, but follow the same number standard.
