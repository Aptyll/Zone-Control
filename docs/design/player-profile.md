# Player profile and match history

Noah, 2026-12-24: "a player profile with a match history and etc, what other popular games have, with a profile picture and maybe a loot system". Code: `src/profile/`. Pictures, skins, the player level and how they are earned belong to `src/collection/`.

## Where it is kept

In the player's own browser. There are no accounts and nothing is sent anywhere: both need Noah's yes first. Clearing the browser's data starts over, another computer is another profile, and Safari (and every browser on an iPhone) deletes what a site saved after [seven days of use without a click there](https://webkit.org/tracking-prevention/#the-7-day-cap-on-all-script-writeable-storage).

**So players can keep a copy.** "Save a copy" on the profile makes a file with everything (`src/profile/copy.ts`), and "Load a copy" joins it with what is there:

- Nothing in the browser is ever lost, however old the file is. Matches are joined by id, items are those of both, and only matches that are new here add points.
- The name, picture and skins are those of the file. It shows whose it is before anything changes.
- Settings only fill in what the player never changed here. Interface size and graphics quality stay behind, because they belong to a computer.
- The signed skill card of quick match is not in the file: loading an old one would undo a lost rating.
- **A file can come from anybody.** Everything in it goes through the same checks as stored data (`clean.ts`, and `clean` in the collection), and ends up in the page only as numbers, known ids and cleaned names. Whoever adds a field has to check it there too.

To make accounts possible later:

- **One door.** Everything the game remembers about a player goes through `Saved` in `src/profile/saved.ts`. An account would be a second place behind the same class.
- **Matches never change and have their own ids**, so the lists of two devices can be joined without asking the player anything. An online match has the same id for the same seat on every device. Loading a copy already does this join (`addMatches`, `takeCollection`), and an account can use the same functions.
- **Never rename or reuse a stored field or key.** Add new ones and fill in the missing ones when reading (`clean.ts`). Damaged data turns into an empty history, never into a crash.

| Key | What | Size |
| --- | --- | --- |
| `zc-profile` | First visit, the name the player typed, and a nickname | Tiny |
| `zc-matches` | One line per match, newest first, the last 1,000 | About 0.5 KB each |
| `zc-details-<id>` | Scoreboard, graph and moments, for the last 100 matches | 4 to 10 KB each |

| `zc-replays` (IndexedDB) | The orders of the last 20 matches, to watch them again, see [replays.md](replays.md) | About 80 KB for a long one |
| `zc-milestones` | Milestones the player has reached, with the day and the match | Tiny |
| `zc-milestones-checked` | The goals and the newest match that this list was made with | Tiny |

Browsers give a site about 5 MB. When there is no room left, the graphs of the oldest matches go first. The numbers are `HISTORY` in `src/config.ts`.

## How a match gets into the history

1. `World.log` (`src/sim/matchLog.ts`) counts every player's soldiers, bunkers and kills every 5 game seconds and notes nukes, fallen bunkers and players who are out. It is part of the simulation, so it is complete even after an online match was replayed to catch up. The simulation never reads it.
2. `MatchRecorder` watches the game and saves the match the moment it is decided for the player: their team won, or its last bunker fell. If the player keeps watching, the details are saved again at the end.
3. Leaving a match, or closing the page, saves it as **left**. It counts neither as a win nor as a defeat. A match left in the first game minute is not saved.
4. The tutorial and test links (`?autostart`, `?bench`) are not saved.

Other code can follow along with `onMatchSaved(fn)`. It runs twice, with the same id, when somebody leaves an online match and comes back to finish it.

## One name

A new player gets a two-word name from our lists ("Calm Pilot", `src/match/names.ts`) at once, so nobody fills in a form before the first match. They can type their own on the profile or when they first play with friends; from then on it is their name everywhere, except in quick match: strangers only ever see the nickname, which comes from the lists, so nobody can greet them with an insult ([matchmaking.md](matchmaking.md)).

Where two words do not fit, as beside the signal buttons, a random name is only its second word: "Tell Pilot" (`shortName`).

A word that is taken off the lists stays valid, so nobody loses the name they have. That is how the animals went ("Silver Falcon"), because Noah does not like them, and Amber, which is also what a computer player is called. A new second word has at most seven letters, or it is cut off behind "Electric". Read all of its pairs before you add it: Guard, Legion and Dawn would fit the arena, but Iron Guard, Silver Legion and Golden Dawn are real fascist groups.

## The screens

They sit in the menu frame ([menus.md](menus.md)). Styles: `src/profile/profile.css`.

| Where | What | File |
| --- | --- | --- |
| Profile, left | Picture, name, level, a few totals, the last ten matches, the newest medals, and the way to a copy | `page.ts`, `copyUi.ts` |
| Profile, Matches | The history by day. A row has the result and place, mode and level, the main soldier, the army over the match as a small line, kills, losses and length | `page.ts` |
| Profile, Statistics | Places, wins against each computer level, soldiers made and killed, personal bests | `page.ts`, numbers in `stats.ts` |
| Profile, Milestones | Every milestone with its medal, the day it was reached, or how far the player is. The first six also stand on the profile of somebody without a match, as a list of things to try | `milestonePage.ts`, `medals.ts` |
| Match details | Result, graph with every team, what happened, scoreboard, and the army of any player in the match | `matchPage.ts`, `graph.ts` |
| Top right of every menu page, Play page, end screen | Picture, name and level; the last match; the milestones and the graph of the match that just ended | `parts.ts` |

What to keep when changing them:

- **Rows stay simple, details open on a click.** That is the main lesson from critiques of the League of Legends match history ([example](https://medium.com/@christopher_nivera/stat-check-critiquing-league-of-legends-match-history-page-19e72a7832ea)).
- **Places, not a win percentage.** With four teams an average player wins one match in four. "25%" reads as failure; second places show that somebody is getting better.
- **The main soldier is the type worth the most minerals to the enemy**, all of them together. Counting heads would say Trooper in nearly every match.
- **Never color alone.** Wins stand up and defeats hang down in the last ten matches, results are written out, and every line of the graph has its name on the life line below it.
- **Hidden things stay hidden.** The skill rating of quick match is never shown.
- **Names in this data can come from other people**: run them through `cleanName`, as `playerNames` does.
- The graph has one life line per team below it: how long the team lasted, its lost bunkers (empty roofs), its nukes and who went out (crosses). Pointing at the list of moments moves the reading line on the graph.

## Milestones

27 things that a player does for the first time, does well, or does often: finish the tutorial, win on Hard, come back from the last bunker, kill 100,000 enemies. What there is stands in `milestones.ts`, the numbers in `MILESTONES` in `src/config.ts`, and what a player has in `reached.ts`.

- **They bring a medal, and eleven of them a profile picture** ([collection.md](collection.md#items) has the list). No points and no crates, so nobody has to play for a goal they do not enjoy to get skins. The page shows the picture beside every milestone that still has one to give.
- **Never in the way of a match.** They show up on the end screen (the three best ones of the match) and on the profile, never while playing. The first one sits on the last card of the tutorial, because the landing page sends new players there first.
- **"First steps" is for new players.** It names the parts of the game that beginners miss, such as a second bunker, the nuke and the Howitzer, without a lesson.
- **Ids are for good.** They are saved in browsers and named by the collection. A test holds the list. Names, texts and numbers can change, and whoever has reached one keeps it.
- **Bronze, steel and gold** say how hard one is, and one to three pips say it again without color. The metals are muted, and nothing glows.
- **Matches from before count**, also for a goal that is added or changed later. The next start of the game then goes through the whole history, one match after the other, so every medal has its real day. Loading a copy does the same with the joined history.
- "Win on Hard" and the like count matches alone and with friends, not quick matches. "Master of the arena" goes by the table "Against the computer" on the statistics page, so only matches alone count.
- Other code: `milestoneReached(id)`, `onMilestone(fn)`, and `findMilestone(id)` for the name and the goal as a sentence.

**[Measured, 2026-12-26]** How many of 52 whole matches bring one, with a computer in the person's seat (`tools/rewards.ts`):

| One match | Metal | Matches |
| --- | --- | --- |
| Kill 3,000 enemies | steel | 25 |
| Lead 100 soldiers at once | steel | 25 |
| Win without losing a bunker | steel | 21 |
| Make all four kinds of soldiers | steel | 19 |
| Kill 50 enemies with one nuke | steel | 17 |
| Destroy 30 buildings | gold | 12 |
| Win on Normal or Hard in under 30 minutes | gold | 2 of 23 such wins |
| Win on Hard | gold | 1 of 12 on Hard |
| Win after you were down to your last bunker | gold | 0 |

So steel comes in every second or third match, and gold in one of five or less. Before this check three numbers did not fit how matches go today: nobody wins on Normal in 15 minutes (the earliest win was at 27), 50 of the 52 matches had 1,000 kills, and 31 had 15 destroyed buildings. Run it again after a change of the pace of matches. A person may be slower or faster; nobody has tried yet. **Ideas for later:** winning with a friend and in quick match, once online play is open to everybody.

## Trying it with a full history

`npx tsx tools/sample-profile.ts > profile.json` plays real matches between computers and prints them as a browser would have saved them. `node tools/profile-e2e.cjs <url> [folder for screenshots]` walks through every screen, for a new player and with such a file (`PROFILE=profile.json`). `tools/other-browsers.mjs` opens the game in Firefox and in Safari's engine; saving and loading a copy works in both.
