# Matchmaking and fair play

Noah, 2026-11-28, on why the original's community shrank: no tutorial, hosts who kicked new players, and teammates who insulted them, trolled or left. "I believe matchmaking fixes this." This is the design that answers it for a game with a handful of players.

**State (2026-12-24):** the logic is in `src/match/` with tests, and nothing calls it yet. The match server, lobby, invite links and rejoining belong to the online matches work ([online.md](online.md)). No hosting is approved, so no server runs a queue. The wait times below come from a simulated crowd, not real players.

## What a player sees

1. Press **Quick match**. A match starts within 20 seconds, always. Computers take the empty seats and are labeled as computers. We never pass one off as a person.
2. For the first 5 minutes of a match, people can take over a computer's seat. That is how two people who were not in the queue at the same moment still meet.
3. If the partner leaves, you command both armies (Noah, D34), and the partner gets theirs back on return. A computer plays only when no person is left on the team.
4. Afterwards: "Play again", and a private "Not my partner again".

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
| Talking | Typed chat, as in StarCraft II (Noah, D33), with a word filter, no links, a spam limit, muting and reporting | |
| Names | Rolled from two word lists in quick match | Nobody can type an insult as a name |

## Skill without accounts

Everyone has a hidden rating: a best guess and how unsure it is. It uses the Plackett-Luce method of [Weng and Lin (2011)](https://jmlr.org/papers/v12/weng11a.html), which handles four teams finishing in order. Computers have fixed ratings, so even matches against computers teach us something. The rating is never shown.

It is kept on a **player card in the player's own browser**, signed by the server so that it cannot be edited (`card.ts`). It holds a random id, the rating, matches played and leave points. We store nothing. Limits: clearing the browser starts over, another device is another card, and an old card can be put back. Accounts, or keeping any of this on a server, need Noah's yes first.

The server does not see the match, so browsers report the finishing order and more than half must agree (`agreedPlaces`). Someone alone with computers could cheat their own rating; the only prize is harder opponents.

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

`npx tsx tools/ai-levels.ts`, 18 matches of 2v2v2v2 on `44c2e3b`, one Easy, one Hard and two Normal pairs per match, corners rotated. **[Measured]**

| Level | Average place (1 is best) | Matches won | Rating used |
| --- | --- | --- | --- |
| Easy | 2.83 | 0 of 18 | 21.5 |
| Normal | 2.44 | 10 of 18, with two pairs in each | 25 |
| Hard | 2.28 | 8 of 18 | 26 |

Easy is clearly weaker. Hard is at most a little stronger than Normal, and 18 matches cannot rule out that they are equal. The fit gave Hard 25.2; 26 is a **[Judgment]** so that players a little above average meet Hard.

Run it again after the AI changes.

## For the server

- When someone queues or a seat opens, and about once a second: `findSeats(party, running, now)` first, then `planMatches(waiting, now, random)`. Both are pure. Times are in seconds.
- `planMatches` returns seats as `{ id }` or `{ ai: level }`, in player order.
- `seatControl` says who plays a seat, `walkedOut` and `nextLeavePoints` what leaving costs, `rateMatch` the new ratings.
- All numbers are in `RATING`, `QUEUE`, `FAIR_PLAY` and `QUICK_MESSAGES` in `src/config.ts`.
