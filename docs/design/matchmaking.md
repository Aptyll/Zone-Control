# Matchmaking and fair play

Noah, 2026-11-28, on why the original's community shrank: no tutorial, hosts who kicked new players, and teammates who insulted them, trolled or left. "I believe matchmaking fixes this." This is the design that answers it for a game with a handful of players.

**State (2026-12-24):** built and working on one machine: button, waiting screen, queue, ratings, chat, reports. The public page does not show any of it, because no hosting is approved. It runs on the rooms of the online matches work ([online.md](online.md)). The wait times below come from a simulated crowd; no strangers have played yet.

Try it: `npm run match-server`, then `VITE_MATCH_SERVER=http://localhost:8787 npm run dev`, and open the page in two different browsers (two tabs of one browser are the same person).

## What a player sees

1. Press **Quick match**. A match starts within 20 seconds, always. Computers take the empty seats and are labeled as computers. We never pass one off as a person.
2. For the first 5 minutes of a match, people can take over a computer's seat. That is how two people who were not in the queue at the same moment still meet.
3. If the partner leaves, you command both armies (Noah, D34), and the partner gets theirs back on return. A computer plays only when no person is left on the team.
4. Afterwards: "Play again", and about the partner a private "Not my partner again" and "Report".

Nobody can kick anyone from a quick match, and there is no vote to kick. Private matches by invite link stay in the hands of whoever opened them.

## The rules

| Topic | Rule | Why |
| --- | --- | --- |
| One queue | 2v2v2v2 only. Free for all stays for solo play and invite links | Every extra queue splits a small crowd |
| New players | In the first 5 matches they only meet other new players and people rated no higher than a beginner. In the first 2, enemy computers are Easy and a computer partner is Normal | Computers can fill any seat, so a bad match is never needed to end a wait |
| Friends together | Matched by the stronger one | A veteran cannot use a beginner to meet beginners |
| Partners | A person before a computer, then similar skill, then even teams | A big gap between partners is what caused the flaming |
| "Not my partner again" | Never on the same team again; can still be opponents | Private, no report, no punishment |
| Leaving | Counts only when other people were still playing and the player was away for more than 2 minutes. Not after losing one's own bunkers. Two in a row give a computer partner until some matches are finished | No bans: a small game cannot spare people, and accidents happen |
| Left behind | Can win rating, cannot lose it | It was not their fault |
| Idle | Asked at 90 s without any input, seat handed over at 120 s, any input takes it back | |
| Talking | Typed chat, as in StarCraft II (Noah, D33). See below | |
| Names | Rolled from two word lists in quick match | Nobody can type an insult as a name |

## Chat

Enter writes to the partner, Shift+Enter to everyone, as in StarCraft II. `src/ui/chat.ts` draws it, `src/match/chat.ts` holds the rules, and the server runs them because a changed browser could skip them.

- **Filter:** English slurs and swearing become stars, links become `[link]`. It misses creative spelling, insults without bad words, and every other language. Do not count on it alone.
- **Spam:** a burst of 4 messages, then one every 2.5 seconds. Repeating yourself counts double.
- **Mute:** click a name. Lasts for the match, and the other person is not told.
- **Report:** only in quick matches. It also mutes. Somebody reported in 3 different matches has their chat switched off for 3 finished matches, and is told so. Several reports in one match count once, so a group of friends cannot silence anybody in one go. The numbers are **[Judgment]**.
- Nothing that is said is stored or logged, so nobody can look into a report afterwards.

**Watch for:** the partner of somebody who leaves gets both armies and all minerals (D34), so a strong player could gain from insulting a weak partner until they go. "Not my partner again" and reports are the only answer so far.

## Skill without accounts

Everyone has a hidden rating: a best guess and how unsure it is. It uses the Plackett-Luce method of [Weng and Lin (2011)](https://jmlr.org/papers/v12/weng11a.html), which handles four teams finishing in order. Computers have fixed ratings, so even matches against computers teach us something. The rating is never shown.

It is kept on a **player card in the player's own browser**, signed by the server so that it cannot be edited (`card.ts`). It holds a random id, the rating, matches played and leave points. We store nothing. Limits: clearing the browser starts over, another device is another card, and an old card can be put back. The server keeps cards in memory for two hours after they were last used, never on disk. Accounts, or keeping any of this on a server, need Noah's yes first.

The server does not see the match, so browsers report the finishing order and more than half must agree (`server/room.ts`). Someone alone with computers could cheat their own rating; the only prize is harder opponents.

A partner who sabotages (nukes hurt one's own side, as in the original) is not detected. "Not my partner again" is the answer for now.

## Does it work with few people?

`npx tsx tools/queue-sim.ts`, 150 simulated hours per row, 2026-12-24. Assumes matches of 15 to 30 real minutes, 3 matches per visit and 30% first-time visitors. These are guesses until we have real players.

| People online | Queue only, wait up to 45 s: matches with no other person | Same, but running matches stay open 5 min | **As built:** wait up to 20 s, open 5 min | As built: average wait |
| --- | --- | --- | --- | --- |
| 2 | 94% | 73% | **72%** | 18 s |
| 5 | 81% | 34% | **39%** | 15 s |
| 10 | 70% | 21% | **23%** | 13 s |
| 20 | 54% | 11% | **12%** | 11 s |
| 50 | 31% | 4% | **4%** | 8 s |

One run per cell, so differences of a few points mean nothing.

So open seats matter far more than a longer wait. A plain queue would leave most people alone with computers until about 20 are online. Below 5 online, agreed play times ("Friday, 8 PM") will help more than any code; that is Joost van Dongen's advice for [small games](https://joostdevblog.blogspot.com/2015/09/designing-matchmaking-for-smaller.html) too, along with one main mode and computers in empty seats.

New players still met someone clearly stronger in up to 8% of their matches: strong players whose rating had not caught up yet.

## Computer strength

`npx tsx tools/ai-levels.ts`, 24 matches of 2v2v2v2 on `1401ea9` (2026-12-25), one Easy, one Hard and two Normal pairs per match, corners rotated. **[Measured]**

| Level | Average place (1 is best) | Matches won | Fits best | Rating used |
| --- | --- | --- | --- | --- |
| Easy | 3.67 | 0 of 24 | 14.3, give or take 6 | 14.5 |
| Normal | 2.56 | 5 of 24, with two pairs in each | 25 | 25 |
| Hard | 1.21 | 19 of 24 | 38.7, give or take 6 | 38.5 |

"Fits best" are the strengths that make these finishing orders most likely in the model that rates people. In between, people rated 20 to 32 meet Normal computers, the rest Easy or Hard ones.

The levels have moved far apart since the version of 2026-12-24 (`44c2e3b`), when Hard won 8 of 18 and got a rating of 26, only one above Normal. With that number, a newcomer who won the two gentle matches would have met Hard computers in the third. Now it is Normal, and Hard only after winning there too.

How strong a computer partner makes somebody follows from the same numbers, but people are not computers: computers never gang up on a team with a person in it, and Easy ones hold back early on. So check these numbers against real matches once there are some.

Run it again after the AI changes.

## How it is put together

- `server/queue.ts`, `QuickMatch`: the queue service. Like the rooms, it knows nothing about sockets or hosting. It needs a `RoomDirectory` (`server/rooms.ts`), a secret to sign cards with, `pulse` about once a second, and the events of its rooms. `tools/match-server.ts` shows the wiring; the address is `/api/queue`.
- `src/match/protocol.ts`: what browser and queue say to each other. `src/match/client.ts`: the browser's side, connected only while waiting, reporting, or collecting a new card after a match.
- `src/ui/quick.ts`: the waiting screen. `src/ui/lobby.ts` plays the match, as for invite links.
- `src/match/queue.ts`: who plays together. `findSeats` (a seat in a running match) is asked first, then `planMatches`. Pure functions, times in seconds.
- `src/match/fairplay.ts`: `seatControl`, `walkedOut`, `nextLeavePoints`, `rateMatch`.
- All numbers are in `RATING`, `QUEUE`, `FAIR_PLAY` and `CHAT` in `src/config.ts`.
- Only equal versions of the game play together, so just after an update there are two small crowds until everybody has refreshed.
- If the queue restarts, running matches go on but no longer change anybody's rating.

**Not built:** friends queueing together (they can use an invite link), accounts, a ranked mode, protection against one person opening many connections.
