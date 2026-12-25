// Plays matches between eight computer players and lists the moments worth filming. film.cjs replays them by seed and time.
// Usage: npx tsx tools/film/scout.ts <first seed> <last seed> [seed with the full story of the blue team]
// Any change to the rules or the computer players makes other matches, so look again before filming again.
import { AI_RADIUS, MAP, SIM_HZ, ST, UT } from '../../src/config';
import { AIController } from '../../src/sim/ai';
import { ringAt } from '../../src/sim/map';
import { World } from '../../src/sim/world';

const [first, last, story] = process.argv.slice(2).map(Number);
const MINUTES = 26;
const C = MAP.size / 2;
/** The four center tiles and what stands around them. */
const inMiddle = (x: number, y: number) => Math.max(Math.abs(x - C), Math.abs(y - C)) < 34;
const at = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const LOOK = 20; // seconds that one shot of a film lasts

interface Second { t: number; shots: number[]; soldiers: number }

for (let seed = first; seed <= last; seed++) {
  const w = new World({ seed, humanPlayer: false, mode: 'teams', randomCorners: false });
  const ais = w.players.map((p) => new AIController(p.id, 'normal'));
  const team = (owner: number) => w.players[owner].team;
  const seconds: Second[] = [];
  const nukes: string[] = [];
  const events: string[] = [];
  let shots = [0, 0, 0, 0];
  while (w.winner < 0 && w.tick < MINUTES * 60 * SIM_HZ) {
    for (const ai of ais) ai.update(w);
    w.step();
    for (const e of w.events) {
      if (e.t === 'shot' && inMiddle(e.x, e.y)) shots[team(e.owner)]++;
      if (e.t === 'nukeBlast' && inMiddle(e.x, e.y)) nukes.push(`${w.time.toFixed(1)}s at ${e.x.toFixed(0)},${e.y.toFixed(0)}`);
      if (e.t === 'built' && e.type === ST.Bunker && team(e.owner) === 0) events.push(`${at(w.time)} (${w.time.toFixed(0)}s) player ${e.owner} built on ring ${ringAt(e.x, e.y)} at ${e.x},${e.y}`);
      if (e.t === 'structDeath' && e.type === ST.Bunker) {
        const near = w.units.filter((u) => u.alive && u.type !== UT.Builder && team(u.owner) === 0 && Math.hypot(u.x - e.x, u.y - e.y) < AI_RADIUS.army).length;
        const by = e.killer >= 0 ? team(e.killer) : -1;
        if (by === 0 || team(e.owner) === 0) events.push(`${at(w.time)} (${w.time.toFixed(0)}s) player ${e.owner} lost a bunker at ${e.x.toFixed(0)},${e.y.toFixed(0)} to team ${by}, ${near} blue soldiers near`);
      }
    }
    w.events.length = 0;
    if (w.tick % SIM_HZ === 0) {
      seconds.push({ t: w.time, shots, soldiers: w.units.filter((u) => u.alive && u.type !== UT.Builder && inMiddle(u.x, u.y)).length });
      shots = [0, 0, 0, 0];
    }
  }
  // a fight between all four teams looks better than one between two, so the two quietest count double
  const looks = seconds.slice(0, -LOOK).map((s, i) => {
    const sum = [0, 1, 2, 3].map((k) => seconds.slice(i, i + LOOK).reduce((n, x) => n + x.shots[k], 0));
    const [a, b, c, d] = [...sum].sort((x, y) => y - x);
    return { t: s.t, soldiers: s.soldiers, sum, score: a + b + 2 * (c + d) };
  }).sort((a, b) => b.score - a.score);
  const best: typeof looks = [];
  for (const l of looks) if (best.length < 4 && best.every((b) => Math.abs(b.t - l.t) > 60)) best.push(l);
  console.log(`seed ${seed}: ${w.winner < 0 ? `nobody won in ${MINUTES} minutes` : `team ${w.winner} won`} at ${at(w.time)}`);
  for (const b of best) console.log(`  fight at ${b.t.toFixed(0)}s: ${b.soldiers} soldiers in the middle, shots per team ${b.sum.join(' ')}`);
  console.log(`  nukes in the middle: ${nukes.join(', ') || 'none'}`);
  if (story === seed || w.winner === 0) for (const e of events) console.log(`  ${e}`);
}
