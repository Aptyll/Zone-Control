# Player profile and match history

Noah, 2026-12-24: "a player profile with a match history and etc, what other popular games have, with a profile picture and maybe a loot system". Code: `src/profile/`. Pictures, skins, the player level and how they are earned belong to `src/collection/`.

## Where it is kept

In the player's own browser. There are no accounts and nothing is sent anywhere: both need Noah's yes first. Clearing the browser's data starts over, another computer is another profile, and Safari throws away what a site saved after seven days without a visit.

To make accounts possible later:

- **One door.** Everything the game remembers about a player goes through `Saved` in `src/profile/saved.ts`. An account would be a second place behind the same class.
- **Matches never change and have their own ids**, so the lists of two devices can be joined without asking the player anything. An online match has the same id for the same seat on every device.
- **Never rename or reuse a stored field or key.** Add new ones and fill in the missing ones when reading (`cleanRecord` in `matches.ts`). Damaged data turns into an empty history, never into a crash.

| Key | What | Size |
| --- | --- | --- |
| `zc-matches` | One line per match, newest first, the last 1,000 | About 0.5 KB each |
| `zc-details-<id>` | Scoreboard, graph and moments, for the last 100 matches | 4 to 10 KB each |

Browsers give a site about 5 MB. When there is no room left, the graphs of the oldest matches go first. The numbers are `HISTORY` in `src/config.ts`.

## How a match gets into the history

1. `World.log` (`src/sim/matchLog.ts`) counts every player's soldiers, bunkers and kills every 5 game seconds and notes nukes, fallen bunkers and players who are out. It is part of the simulation, so it is complete even after an online match was replayed to catch up. The simulation never reads it.
2. `MatchRecorder` watches the game and saves the match the moment it is decided for the player: their team won, or its last bunker fell. If the player keeps watching, the details are saved again at the end.
3. Leaving a match, or closing the page, saves it as **left**. It counts neither as a win nor as a defeat. A match left in the first game minute is not saved.
4. The tutorial and test links (`?autostart`, `?bench`) are not saved.

Other code can follow along with `onMatchSaved(fn)`. It runs twice, with the same id, when somebody leaves an online match and comes back to finish it.
