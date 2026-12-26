import './profile.css';
import { STRUCT_STATS, UPGRADES, UT } from '../config';
import { addPage } from '../menu/pages';
import { findTape } from '../replay/store';
import type { Tape } from '../replay/tape';
import { fmtTime, number } from '../ui/format';
import { icon, type IconName } from '../ui/icons';
import { portrait } from '../ui/portraits';
import { WHAT, matchGraph, momentMark, teamName, teamsOf, type Look, type MatchGraph, type What } from './graph';
import { findMatch, matchDetails } from './matches';
import { choices, unitBars } from './pieces';
import type { MatchDetails, MatchMoment, MatchPlayer, MatchRecord, MatchStats } from './record';
import { mainSoldier } from './stats';
import { MODE_NAMES, RESULT_NAMES, colorsOf, dayName, momentText, ordinal, playerNames, rivals, timeOfDay } from './text';

/** Everything that is known about one match: its result, the graph with its big moments, the scoreboard, and every army. */

/** Columns of the scoreboard. `best` marks the highest number, where more is better. */
const COLUMNS: Array<{ of: keyof MatchStats; label: string; best?: boolean }> = [
  { of: 'kills', label: 'Kills', best: true }, { of: 'losses', label: 'Losses' }, { of: 'army', label: 'Largest army', best: true },
  { of: 'minerals', label: 'Minerals earned', best: true }, { of: 'bunkersBuilt', label: 'Bunkers built', best: true }, { of: 'bunkersLost', label: 'Bunkers lost' },
  { of: 'destroyed', label: 'Buildings destroyed', best: true }, { of: 'nukes', label: 'Nukes' }, { of: 'score', label: 'Score', best: true },
];
const BUILDING_ICONS: IconName[] = ['bunker', 'depot', 'sensor', 'shieldTower', 'turret', 'howitzer'];

function headline(m: MatchRecord, color: string): HTMLElement {
  const el = document.createElement('section');
  el.className = `plate match-head ${m.result}`;
  const fact = (label: string, value: string) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
  el.innerHTML = `
    <span class="head-unit"></span>
    <div class="head-text"><h1>${RESULT_NAMES[m.result]}</h1>
      <p>${m.result === 'left' ? '' : `<b>${ordinal(m.place)} of ${m.teams}</b>`}${MODE_NAMES[m.mode]}, ${rivals(m)}<span>${dayName(m.at)}, ${timeOfDay(m.at)}</span></p></div>
    <dl>${fact('Kills', number(m.stats.kills))}${fact('Losses', number(m.stats.losses))}${fact('Largest army', number(m.stats.army))}${fact('Match time', fmtTime(m.clock))}</dl>`;
  el.querySelector('.head-unit')!.append(portrait(mainSoldier(m.made) ?? UT.Trooper, color, 96));
  return el;
}

/** `old`: the rules have changed since, so the replay would show another match. */
function replayButton(tape: Tape | 'old', watch: () => void): HTMLElement {
  if (tape === 'old') return Object.assign(document.createElement('p'), { className: 'muted head-replay', textContent: 'The game has changed since. This replay no longer plays.' });
  const b = document.createElement('button');
  b.className = 'big-btn head-replay';
  b.innerHTML = `${icon('play')}Watch the replay`;
  b.addEventListener('click', watch);
  return b;
}

/** The big moments as a list. Pointing at one shows it on the graph. */
function momentList(d: MatchDetails, look: Look, graph: () => MatchGraph): HTMLElement {
  const el = document.createElement('section');
  el.className = 'plate moments';
  const involved = (m: MatchMoment) => m.player === d.me || ('by' in m && m.by === d.me);
  const rows = d.moments.flatMap((m) => {
    const text = momentText(d, m, look.names);
    return text === null ? [] : [`<li data-at="${m.at}"${involved(m) ? ' class="mine"' : ''}><time>${fmtTime(m.at)}</time>${momentMark(m.t, look.colors[m.player])}<span>${text}</span></li>`];
  });
  const winners = teamsOf(d).find((t) => t.place === 1);
  if (winners) rows.push(`<li class="end${winners.own ? ' mine' : ''}" data-at="${d.clock}"><time>${fmtTime(d.clock)}</time><i class="moment-mark">${icon('rally')}</i><span>${teamName(winners, look)} won</span></li>`);
  el.innerHTML = `<h3>What happened</h3>${rows.length ? `<ol>${rows.join('')}</ol>` : '<p class="muted">Nobody lost a bunker or used a nuke.</p>'}`;
  el.addEventListener('pointerover', (e) => {
    const at = (e.target as HTMLElement).closest('li')?.dataset.at;
    graph().point(at === undefined ? null : Number(at));
  });
  el.addEventListener('pointerleave', () => graph().point(null));
  return el;
}

function scoreboard(d: MatchDetails, look: Look, pick: (player: number) => void): HTMLElement {
  const el = document.createElement('section');
  el.className = 'plate board';
  const largest = COLUMNS.map((c) => Math.max(1, ...d.players.map((p) => p.stats[c.of])));
  const status = (p: MatchPlayer, place: number | null) => (place === 1 ? '<span class="win">Winner</span>' : p.outAt !== null ? `Out at ${fmtTime(p.outAt)}` : 'Still in');
  el.innerHTML = `<h3>Scoreboard</h3><div class="board-scroll"><table><thead><tr><th></th><th>Player</th><th></th>${COLUMNS.map((c) => `<th>${c.label}</th>`).join('')}</tr></thead>
    ${teamsOf(d).map((t) => `<tbody${t.own ? ' class="own"' : ''}>${t.players.map((i, k) => {
      const p = d.players[i];
      return `<tr data-player="${i}"><td>${k ? '' : t.place ?? ''}</td><td><button aria-pressed="false" data-tip="Show this army below"><i class="dot" style="background:${look.colors[i]}"></i>${look.names[i]}</button></td><td>${status(p, t.place)}</td>
        ${COLUMNS.map((c, n) => `<td${c.best && p.stats[c.of] === largest[n] ? ' class="best"' : ''}>${number(p.stats[c.of], largest[n])}</td>`).join('')}</tr>`;
    }).join('')}</tbody>`).join('')}</table></div>`;
  el.addEventListener('click', (e) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-player]');
    if (row) pick(Number(row.dataset.player));
  });
  return el;
}

/** The soldiers, upgrades and buildings of one player. */
function army(host: HTMLElement, p: Pick<MatchPlayer, 'made' | 'killed'> & Partial<MatchPlayer>, name: string, color: string): void {
  const chip = (picture: string, label: string, n: number, tip = '') => `<span class="chip-line"${tip ? ` data-tip="${tip}"` : ''}>${picture}${label}<b>${n}</b></span>`;
  const upgrades = p.upgrades ? UPGRADES.filter((u) => p.upgrades![u.id]).map((u) => chip(icon(u.id as IconName), u.name, p.upgrades![u.id], u.blurb)) : [];
  const buildings = p.buildings?.map((n, type) => (n ? chip(icon(BUILDING_ICONS[type]), STRUCT_STATS[type].name, n) : '')).filter(Boolean) ?? [];
  const mine = name === 'You';
  host.innerHTML = `<h3>${mine ? 'Your army' : `${name}'s army`}</h3><div class="army-cols"><div class="army-units"></div>
    ${p.upgrades ? `<div><h4>Upgrades and their level</h4><div class="chip-lines">${upgrades.join('') || '<p class="muted">None</p>'}</div>
    <h4>Built during the match</h4><div class="chip-lines">${buildings.join('') || '<p class="muted">Nothing</p>'}</div></div>` : ''}</div>`;
  host.querySelector('.army-units')!.append(unitBars(p.made, p.killed, color, `Enemies ${mine ? 'you' : 'they'} killed`));
}

addPage({
  id: 'match',
  title: 'Match details',
  mount(host, { arg, game }) {
    const m = findMatch(String(arg));
    if (!m) {
      host.innerHTML = '<div class="page-col"><section class="plate"><p>This match is no longer in your history.</p></section></div>';
      return;
    }
    const d = matchDetails(m.id);
    const colors = colorsOf(m);
    const color = colors[d?.me ?? 0];
    const page = document.createElement('div');
    page.className = 'match-page';
    page.style.setProperty('--you', color); // the player sat in another seat in some online matches
    host.append(page);
    page.append(headline(m, color));
    void findTape(m.id).then((tape) => {
      if (tape) page.querySelector('.match-head')!.append(replayButton(tape, () => game.startReplay(tape as Tape)));
    });
    const armyPlate = document.createElement('section');
    armyPlate.className = 'plate army';
    if (!d) {
      page.insertAdjacentHTML('beforeend', '<section class="plate"><p class="muted">The graph and the scoreboard are kept for your newest matches only. This one is older.</p></section>');
      army(armyPlate, m, 'You', color);
      page.append(armyPlate);
      return;
    }
    const look: Look = { colors, names: playerNames(m, d) };
    const row = document.createElement('div');
    row.className = 'match-story';
    row.innerHTML = '<section class="plate"><div class="graph-head"></div><div></div></section>';
    page.append(row);
    let what: What = 'soldiers';
    const graph = matchGraph(row.querySelector<HTMLElement>('.graph-head + div')!, d, look, 236);
    const head = row.querySelector('.graph-head')!;
    const drawHead = () => {
      head.replaceChildren(Object.assign(document.createElement('h3'), { textContent: `${WHAT[what]} of each team` }), choices('Graph', what, Object.entries(WHAT) as Array<[What, string]>, (next) => {
        what = next;
        graph.show(what);
        drawHead();
      }));
    };
    drawHead();
    row.append(momentList(d, look, () => graph));
    const show = (player: number) => {
      army(armyPlate, d.players[player], look.names[player], colors[player]);
      board.querySelectorAll<HTMLElement>('[data-player]').forEach((r) => {
        const on = Number(r.dataset.player) === player;
        r.classList.toggle('on', on);
        r.querySelector('button')!.setAttribute('aria-pressed', String(on));
      });
    };
    const board = scoreboard(d, look, show);
    page.append(board, armyPlate);
    show(d.me);
    return () => graph.stop();
  },
});
