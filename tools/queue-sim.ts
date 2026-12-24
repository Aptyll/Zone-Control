/**
 * What quick match feels like with a small crowd. People arrive at random, queue, play and queue again.
 * No game is simulated: a match simply takes as long as a real one and goes to teams by their skill.
 *
 *   npx tsx tools/queue-sim.ts                    a table for several crowd sizes
 *   npx tsx tools/queue-sim.ts --set maxWait=90   the same with another QUEUE value
 */
import { QUEUE, RATING } from '../src/config';
import { findSeats, planMatches, type OpenMatch, type Party } from '../src/match/queue';
import { aiRating, rate, startRating, winChances, type Rating } from '../src/match/rating';
import { Rng } from '../src/sim/rng';

for (let i = 0; i < process.argv.length; i++) {
  if (process.argv[i] !== '--set') continue;
  const [key, value] = process.argv[i + 1].split('=');
  if (!(key in QUEUE)) throw new Error(`--set: QUEUE has no ${key}`);
  (QUEUE as Record<string, unknown>)[key] = Number(value);
}

const HOURS = 150;
const PER_SITTING = 3; // matches somebody plays before going offline
const MATCH_MINUTES = [15, 30]; // real minutes
const NEWCOMERS = 0.3; // share of sittings by somebody who never played

interface Person { party: Party; skill: number; left: number }
interface Running extends OpenMatch { ends: number; who: Person[] }

function crowd(online: number) {
  const rng = new Rng(online * 1000 + 1);
  const random = () => rng.next();
  const gauss = () => { let s = 0; for (let i = 0; i < 12; i++) s += rng.next(); return s - 6; };
  let id = 0;
  const make = (skill: number): Person => ({ skill, left: 0, party: { since: 0, players: [{ id: `p${id++}`, rating: startRating(), games: 0, leavePoints: 0, avoid: [] }] } });
  const self = (p: Person) => p.party.players[0];
  const regulars = new Set(Array.from({ length: online * 6 }, () => make(RATING.start.mu + 5 * gauss())));
  const away = [...regulars];
  let waiting: Person[] = [];
  let playing: Running[] = [];
  const minutes = (MATCH_MINUTES[0] + MATCH_MINUTES[1]) / 2;
  const sittingsPerHour = online / ((PER_SITTING * (minutes + QUEUE.maxWait / 60)) / 60);

  let waits = 0, starts = 0, seats = 0, humans = 0, withHuman = 0, alone = 0, gap = 0, gaps = 0, newMet = 0, newSeats = 0, favorite = 0, matches = 0;
  const settled = (now: number) => now > HOURS * 3600 * 0.2; // the first fifth only settles ratings
  const waited = (p: Person, now: number) => { if (settled(now)) { waits += now - p.party.since; starts++; } };

  const finish = (m: Running, now: number) => {
    const at = (i: number) => { const s = m.seats[i]; return 'id' in s ? m.who.find((p) => self(p).id === s.id)! : null; };
    const teams = [0, 1, 2, 3].map((t) => [t * 2, t * 2 + 1]);
    const known = teams.map((t) => t.map((i): Rating => { const s = m.seats[i]; return 'ai' in s ? aiRating(s.ai) : self(at(i)!).rating; }));
    const real = teams.map((t, k) => t.reduce((a, i, j) => a + (at(i)?.skill ?? known[k][j].mu), 0));
    if (settled(now)) {
      const fresh = m.who.filter((p) => self(p).games < QUEUE.newGames);
      matches++;
      seats += m.who.length;
      humans += m.who.length ** 2;
      if (m.who.length === 1) alone++;
      for (const t of teams) {
        const [a, b] = t.map(at);
        if (a && b) { withHuman += 2; gap += Math.abs(a.skill - b.skill); gaps++; }
      }
      newSeats += fresh.length;
      newMet += fresh.filter(() => m.who.some((q) => q.skill > RATING.start.mu + 5)).length;
      favorite += Math.max(...winChances(known));
    }
    const luck = real.map((s) => s + RATING.beta * Math.SQRT2 * gauss());
    const after = rate(known, luck.map((l) => 1 + luck.filter((o) => o > l).length));
    teams.forEach((t, k) => t.forEach((i, j) => { const p = at(i); if (p) { self(p).rating = after[k][j]; self(p).games++; } }));
    for (const p of m.who) {
      if (--p.left > 0) { p.party.since = now; waiting.push(p); } else if (regulars.has(p)) away.push(p);
    }
  };

  for (let now = 0; now < HOURS * 3600; now++) {
    if (rng.next() < sittingsPerHour / 3600) {
      const p = rng.next() < NEWCOMERS || !away.length ? make(RATING.start.mu - 4 + 4 * gauss()) : away.splice(rng.int(0, away.length - 1), 1)[0];
      p.left = PER_SITTING;
      p.party.since = now;
      waiting.push(p);
    }
    if (playing.some((m) => m.ends <= now)) {
      const done = playing.filter((m) => m.ends <= now);
      playing = playing.filter((m) => m.ends > now);
      for (const m of done) finish(m, now);
    }
    if (!waiting.length) continue;
    waiting = waiting.filter((p) => {
      const got = QUEUE.joinWindow > 0 && findSeats(p.party, playing, now);
      if (!got) return true;
      const m = got.match as Running;
      m.seats[got.seats[0]] = { id: self(p).id };
      m.parties.push(p.party);
      m.who.push(p);
      waited(p, now);
      return false;
    });
    for (const plan of planMatches(waiting.map((p) => p.party), now, random)) {
      const who = waiting.filter((p) => plan.parties.includes(p.party));
      waiting = waiting.filter((p) => !who.includes(p));
      for (const p of who) waited(p, now);
      playing.push({ ...plan, startedAt: now, ends: now + rng.range(MATCH_MINUTES[0], MATCH_MINUTES[1]) * 60, who });
    }
  }
  const pct = (a: number, b: number) => `${Math.round((100 * a) / Math.max(1, b))}%`;
  return {
    'people online': online,
    'avg wait (s)': Math.round(waits / starts),
    'people in your match': +(humans / seats).toFixed(1),
    'no other person': pct(alone, seats),
    'person as partner': pct(withHuman, seats),
    'partner skill gap': +(gap / Math.max(1, gaps)).toFixed(1),
    'new player met a strong one': pct(newMet, newSeats),
    'favorite wins': pct(favorite, matches),
  };
}

console.log(`wait at most ${QUEUE.maxWait} s, running matches open for ${QUEUE.joinWindow} s, ${HOURS} simulated hours each`);
console.table([2, 5, 10, 20, 50, 100].map(crowd));
