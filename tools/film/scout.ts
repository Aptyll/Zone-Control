// Plays matches between eight computer players and lists the moments worth filming. film.cjs replays them by seed and time.
// Usage: npx tsx tools/film/scout.ts <first seed> <last seed> [seed with the full story of the blue team, or "all"]
// Any change to the rules or the computer players makes other matches, so look again before filming again.
import { AI_RADIUS, MAP, SIM_HZ, ST, UT } from '../../src/config';
import { AIController } from '../../src/sim/ai';
import { ringAt } from '../../src/sim/map';
import { World } from '../../src/sim/world';

const [first, last] = process.argv.slice(2).map(Number);
const story = process.argv[4];
const MINUTES = 40; // most matches are decided after about half an hour
const C = MAP.size / 2;
/** The four center tiles and what stands around them. */
const inMiddle = (x: number, y: number) => Math.max(Math.abs(x - C), Math.abs(y - C)) < 34;
const at = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const LOOK = 20; // seconds that one shot of a film lasts
/** Half of what a player sees at once, zoomed in as in "How a match goes", and how many seconds of a match that film shows of a fight. */
const VIEW = { x: 30, y: 13, seconds: 9 };

interface Second { t: number; shots: number[]; soldiers: number; all: { x: number; y: number; team: number }[] }
interface Kill { t: number; x: number; y: number }

for (let seed = first; seed <= last; seed++) {
  const w = new World({ seed, humanPlayer: false, mode: 'teams', randomCorners: false });
  const ais = w.players.map((p) => new AIController(p.id, 'normal'));
  const team = (owner: number) => w.players[owner].team;
  const seconds: Second[] = [];
  const nukes: string[] = [];
  const events: string[] = [];
  const finished = new Set(w.structures.filter((b) => b.type === ST.Bunker).map((b) => `${b.x},${b.y}`));
  const kills: Kill[] = []; // of the first player, who sees what each one pays
  const blasts: number[] = []; // and when their nukes went off
  let shots = [0, 0, 0, 0];
  while (w.winner < 0 && w.tick < MINUTES * 60 * SIM_HZ) {
    for (const ai of ais) ai.update(w);
    w.step();
    for (const e of w.events) {
      if (e.t === 'shot' && inMiddle(e.x, e.y)) shots[team(e.owner)]++;
      if (e.t === 'death' && e.killer === 0) kills.push({ t: w.time, x: e.x, y: e.y });
      if (e.t === 'nukeBlast' && e.owner === 0) blasts.push(w.time);
      if (e.t === 'nukeBlast' && inMiddle(e.x, e.y)) {
        const near = w.units.filter((u) => u.alive && u.type !== UT.Builder && Math.hypot(u.x - e.x, u.y - e.y) < 45);
        const side = near.filter((u) => team(u.owner) === team(e.owner));
        const [dx, dy] = [side.reduce((n, u) => n + u.x - e.x, 0) / side.length, side.reduce((n, u) => n + u.y - e.y, 0) / side.length];
        const from = side.length ? `, its own army ${Math.hypot(dx, dy).toFixed(0)} away at yaw ${((Math.atan2(dx, dy) * 180) / Math.PI).toFixed(0)}` : '';
        nukes.push(`player ${e.owner} at ${w.time.toFixed(1)}s at ${e.x.toFixed(0)},${e.y.toFixed(0)}: ${e.kills} killed, near it still ${[0, 1, 2, 3].map((k) => near.filter((u) => team(u.owner) === k).length).join(' ')} per team${from}`);
      }
      if (e.t === 'built' && e.type === ST.Bunker) finished.add(`${e.x},${e.y}`);
      if (e.t === 'built' && e.type === ST.Bunker && team(e.owner) === 0) events.push(`${at(w.time)} (${w.time.toFixed(0)}s) player ${e.owner} built on ring ${ringAt(e.x, e.y)} at ${e.x},${e.y}`);
      if (e.t === 'structDeath' && e.type === ST.Bunker) {
        const near = w.units.filter((u) => u.alive && u.type !== UT.Builder && team(u.owner) === 0 && Math.hypot(u.x - e.x, u.y - e.y) < AI_RADIUS.army).length;
        const by = e.killer >= 0 ? team(e.killer) : -1;
        const what = finished.delete(`${e.x},${e.y}`) ? 'a bunker' : 'an unfinished bunker';
        if (by === 0 || team(e.owner) === 0) events.push(`${at(w.time)} (${w.time.toFixed(0)}s) player ${e.owner} lost ${what} at ${e.x.toFixed(0)},${e.y.toFixed(0)} to team ${by}, ${near} blue soldiers near`);
      }
    }
    w.events.length = 0;
    if (w.tick % SIM_HZ === 0) {
      const all = w.units.filter((u) => u.alive && u.type !== UT.Builder).map((u) => ({ x: u.x, y: u.y, team: team(u.owner) }));
      seconds.push({ t: w.time, shots, soldiers: all.filter((u) => inMiddle(u.x, u.y)).length, all });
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
  const inView = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) < VIEW.x && Math.abs(a.y - b.y) < VIEW.y;
  const shot = kills.filter((k) => blasts.every((t) => Math.abs(k.t - t) > 0.5));
  const own = shot.map((k) => {
    const all = seconds[Math.min(seconds.length - 1, Math.round(k.t))].all.filter((u) => inView(u, k));
    const blue = all.filter((u) => u.team === 0).length;
    return { ...k, paid: shot.filter((x) => x.t >= k.t && x.t < k.t + VIEW.seconds && inView(x, k)).length, blue, others: all.length - blue };
  }).filter((k) => k.blue > 11).sort((a, b) => b.paid - a.paid);
  const fights: typeof own = [];
  for (const f of own) if (fights.length < 4 && fights.every((b) => Math.abs(b.t - f.t) > 30)) fights.push(f);
  const winner = w.winner < 0 ? -1 : team(w.winner);
  console.log(`seed ${seed}: ${winner < 0 ? `nobody won in ${MINUTES} minutes` : `team ${winner} won`} at ${at(w.time)} (${w.time.toFixed(1)}s)`);
  for (const b of best) console.log(`  fight at ${b.t.toFixed(0)}s: ${b.soldiers} soldiers in the middle, shots per team ${b.sum.join(' ')}`);
  for (const f of fights) console.log(`  the first player kills ${f.paid} from ${f.t.toFixed(0)}s at ${f.x.toFixed(0)},${f.y.toFixed(0)}, with ${f.blue} blue soldiers and ${f.others} others in the picture`);
  for (const n of nukes) console.log(`  nuke in the middle of ${n}`);
  if (story === 'all' || story === String(seed) || winner === 0) for (const e of events) console.log(`  ${e}`);
}
