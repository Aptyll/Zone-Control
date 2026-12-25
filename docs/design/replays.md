# Replays: watching a match again

StarCraft II saves a replay of every match, and players of the original learn from them: the coaching videos on YouTube are replays with the fog off, a timeline, and a table of everybody's upgrades ([what we saw there](original-reference.md#seen-in-videos)). Ours does the same, right after a match and later from its page in the history. It changes no rule.

## What the player gets

- **Watch the replay** on the results and on the page of a match. Leaving a replay leads to that page.
- **The bar at the bottom:** a timeline with every nuke, fallen bunker and player who went out, in the colors of the match page. Click or drag to go there. Space plays and stops. Half to eight times the speed. "Next big moment" starts a few seconds before it.
- **Follow the fights** is on at first: the camera goes where the fighting is, with the same code as for a player who is out (`Follower` in `src/team/watch.ts`). Moving the camera turns it off.
- **The table at top left:** upgrades, bunkers, nukes, minerals and soldiers of all players, side by side. It answers "why did they win that fight". A click on a name shows only what that player saw, fog included. "Everything" is the start.
- Nobody can give orders. A replay is not saved as a match and pays nothing.

## How it works

The simulation gives the same match for the same start and the same orders, so a **tape** holds just those (`src/replay/tape.ts`). A match of 50 minutes is about 80 KB. `Game.act` writes a match alone, `OnlineMatch.played` one with other people.

- **Other versions cannot play it.** A tape carries the fingerprint of the rules (`version`, see [online.md](online.md)). After an update that changes the simulation the match page says that this match can no longer be watched. Its graph and scoreboard stay.
- **Going back** starts from a copy of the match that is kept every game minute, or every second one when a match is long (`REPLAY` in `src/replay/replay.ts`).
- **Going far ahead** would mean playing everything in between: 54 seconds for a 50 minute match in a cloud container. So a worker plays the whole match beside the page from the start and sends its copies (`ahead.ts`, `worker.ts`). Once it was done, the same jump took 3 seconds or less. A jump before that is as slow as the worker is.
- A message loses the classes of objects, so `ship.ts` sends them along. **A new class in `src/sim` that holds a part of the match must be added to its list**, or the test fails.
- Copies in memory took about 200 MB for a match of 50 minutes.
- Tapes are in IndexedDB (`zc-replays`), the newest 20 (`REPLAY.matches`), because localStorage has no room for them. They are not in the profile's copy file.

## Checking a change

- `tests/replay.test.ts` plays matches with random orders and compares fingerprints while playing, after jumps, with copies from the worker, with other people, and after taking over an army.
- `tools/replay-e2e.cjs` plays a whole match in a browser and watches it again. It takes about four minutes.

## Not there yet

- The results of an online match have no button. Its replay is on its page in the history.
- Sending a replay to a friend. It is a small file, but needs the same version on both sides.
