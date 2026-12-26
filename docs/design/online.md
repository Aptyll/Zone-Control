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

`npx tsx tools/sync-check.ts` prints fingerprints of two long matches. They must be identical in every engine. Last checked 2026-12-26: Node 22 (Chrome's V8), Bun 1.5 (Safari's JavaScriptCore) and Firefox 162 all agreed, on an x86 machine. ARM machines (phones, newer Macs) are not checked, but follow the same number standard.

**Versions.** Everybody in a match must run the same rules. The build makes a fingerprint of `src/net/sim.ts`, `src/net/protocol.ts` and every file they import (`matchVersion` in `vite.config.ts`), so `src/config.ts` and all of `src/sim` count, and drawing, sound and menus do not. Keep numbers that only concern looks out of `src/config.ts`: each change there cuts running matches off from people who reload.

## Trying it on your own machine

```
npm run match-server                                         # terminal 1
VITE_MATCH_SERVER=http://localhost:8787 npm run dev          # terminal 2
```

Open the game twice, choose "Play with friends" in one and open the link in the other. `LAG=100 JITTER=80 npm run match-server` makes the connection bad on purpose.

Without `VITE_MATCH_SERVER` the game shows no trace of online play. That is how the public page is built today: Noah decided on 2026-12-24 not to set up a match server yet.

## What happens when

| Event | What the others see |
|---|---|
| Somebody has a slow connection or computer | Nothing. Their own screen falls behind and catches up. |
| Drop shorter than 4 seconds | Nothing. The browser fetches what it missed. |
| Longer drop, closed tab, Leave, or two minutes without touching anything | The partner commands both armies (Noah's choice, 2026-12-24). With no person left on the team, a computer player takes the seat. Everybody gets a notice. |
| They open the link again | Their browser replays the match quickly, then gets the seat back. |
| Two browsers show different matches (should not happen) | The one in the minority is sent the match again. The server logs it. |
| Somebody shares control | Their partner may order their army too ([controls.md](controls.md#sharing-control)). The server lets those orders through, and forgets it when a seat of the team changes hands. |
| Somebody without bunkers takes over their computer partner's army | From then on they give its orders, until they leave or a new person takes the seat. The server cannot know who has bunkers left, so it lets orders for a computer partner through, and every browser ignores them while the computer still plays (`MatchSim`). |
| The host leaves the lobby | The next person becomes host. |
| The game is updated, and nothing that decides a match changed | Nothing. Old and new pages play together. |
| The game is updated while people sit in a lobby | As soon as somebody arrives with the new version, the other pages load it by themselves and keep their seats. |
| The game is updated during a match | The match goes on. Whoever reloads the page cannot get back in and is told why. |

Somebody who is offline when the match ends keeps the place for as long as the others look at the results: coming back plays the rest and shows the end. If the others are already in the lobby, that is where they land.

A replay costs real time: about 2 ms per tick late in a busy match, so coming back by reloading the page after 20 minutes takes 20 to 60 seconds, depending on the computer. The game spends 100 ms of every frame on it (`CATCH_UP_MS`) and draws the world only twice a second (`CATCH_UP_PICTURE_MS`). These long frames do not count for the automatic graphics quality. The browser remembers its seat, so reopening the link after closing the tab goes straight back in. A drop without a reload does not need it.

Measured with four browsers and the local server (2026-12-24): an order takes effect 0.11 to 0.16 seconds after the click without lag, and about 0.4 seconds with 100 ms delay each way plus up to 80 ms of jitter. The picture did not freeze in either case, except in the browser whose connection was cut (0.6 seconds).

Tested again on 2026-12-26, after two days of changes to rules, fights and the HUD, on both servers and all on one machine:

- Four browsers in a quick match with a late join, a refresh, a leaver and a connection cut at the end; two partners sharing control (`tools/online-e2e.cjs`).
- A whole match of 24 game minutes between three browsers on the local Cloudflare version, run at five times the speed: 1,015 fingerprints compared, no difference.
- Chrome, Firefox and Safari's engine (`tools/other-browsers.mjs`) in one match for two minutes, with a reload and a cut: no difference and no errors. Without a graphics card Safari's engine drew only 2 to 8 pictures a second and still kept up. How fast it is on a real Mac is unknown.

Not tested: a real internet connection, a real Mac or phone, and real people.

## Skins and pictures

Everybody sees what the others wear ([collection.md](collection.md#what-the-others-see)). A browser sends its look with `join`, and again with `look` when it changes, also in the middle of a match. The server passes it on in the list of people (`LobbyPlayer.look`), like a name.

- **Looks never enter the match.** They are not in `MatchSetup`, not among the orders and not in `src/sim`, so they cannot make two browsers disagree.
- The server does not know which items exist. It passes on at most eight short ids (`cleanLook`), and each browser leaves out the ones it does not know.
- `OnlineMatch.looks` keeps them by seat for the whole match, because the army of somebody who left is still there.
- Without accounts nobody can check whether a player really owns what they wear. That is one more reason why items only change looks.

## The server's parts

- `server/room.ts`: one match with its lobby. No sockets, timers or hosting inside, so tests drive it directly.
- `server/rooms.ts`: `RoomDirectory`, what quick match may ask of rooms (start a prepared match, give a computer's seat to somebody new) and hears back (started, left, returned, claimed, ended, closed). `LocalRooms` is the version for one process. The queue on top of it is `server/queue.ts` ([matchmaking.md](matchmaking.md)).
- `tools/match-server.ts`: Node, for your own machine.
- `server/cloudflare/`: the same rooms on Cloudflare Workers, one Durable Object per match and a single one for the quick match queue. **Not deployed.** `npx wrangler@4 dev -c server/cloudflare/wrangler.jsonc` runs it locally in Cloudflare's own runtime, without an account. Tested there on 2026-12-24 with four browsers: matches by link, and quick match with a late join, a refresh, a leaver, new ratings and a second match (the end of the match was forced by script).
  - The queue lives in memory only, and Cloudflare clears an object that nobody calls. So a room with a quick match calls the queue every 30 seconds, and the queue stays 10 minutes after the last match. On a quiet day a leaver who returns later than that brings the old card back.
  - The queue stores one thing: the random key that signs the cards, made on first use. Deleting the object starts everybody's rating over.

The server believes nothing it is told: every order is checked and rebuilt field by field (`checkOrder`), counts only for seats the sender commands, and senders are limited in speed and size. Names are reduced to letters, digits and `_.-`. Results count when more than half of the browsers agree. Chat is passed on and never stored.

## Hosting, for when Noah decides

Prices read on 2026-12-24, and Cloudflare's again on 2026-12-26.

| | Cost | Good | Bad |
|---|---|---|---|
| Cloudflare Workers, free plan | $0 | No server to look after, room for about 25 hours of matches a day by both limits (13,000 GB-s of running time, 100,000 requests where 20 messages count as one) | Deploying a new version ends running matches |
| Cloudflare Workers, paid | $5 a month, about 870 match hours included | Same, then less than a cent per extra match hour | |
| Fly.io, smallest machine | $2.19 a month plus traffic | Plain Node, `LocalRooms` works as it is | One location, needs looking after |

The 25 hours are worked out from the price list, not measured. Quick match shares them: the queue runs while anybody waits or plays, so quick matches one after another get about 14 hours a day, and several at once share a single queue.
