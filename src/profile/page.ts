import './profile.css';
import { MODES, RING_SPAWN, UNIT_STATS, UT, type Difficulty, type Mode } from '../config';
import { myPicture, onCollectionChange, pictureEl, playerLevel } from '../collection';
import { boardPicture } from '../menu/board';
import type { Menu } from '../menu/menu';
import { addPage } from '../menu/pages';
import { MAX_NAME } from '../net/protocol';
import { playerLook } from '../render/palette';
import { fmtTime } from '../ui/format';
import { icon } from '../ui/icons';
import { portrait } from '../ui/portraits';
import { armyShape } from './graph';
import { allMatches, onMatchesChange } from './matches';
import { copyFoot, openCopy } from './copyUi';
import { medal } from './medals';
import { milestoneCount, milestoneGroups } from './milestonePage';
import { MILESTONES } from './milestones';
import { choices, unitBars } from './pieces';
import { nickname, playerName, rename, typedName } from './profile';
import { onMilestonesChange, reachedOnes } from './reached';
import type { MatchRecord, Result } from './record';
import { against, bestsOf, careerOf, mainSoldier, type Best, type Career } from './stats';
import { LEVEL_NAMES, MODE_NAMES, RESULT_NAMES, colorsOf, count, dayName, duration, number, ordinal, rivals, timeOfDay } from './text';

/** The profile: who the player is on the left, and their matches or statistics on the right. */

const PAGE = 25;
const TABS = { matches: 'Matches', stats: 'Statistics', milestones: 'Milestones' };
type Tab = keyof typeof TABS;
const MODES_LIST = Object.keys(MODES) as Mode[];

/** What the player looked at last, for the way back from a match. */
const view = { tab: 'matches' as Tab, mode: 'all' as Mode | 'all', result: 'all' as Result | 'all', rows: PAGE, scroll: 0 };

const kept = (m: MatchRecord) => (view.mode === 'all' || m.mode === view.mode);

// ------------------------------------------------------------------ the player

function card(host: HTMLElement, all: Career, menu: Menu, foot: (host: HTMLElement) => void): void {
  const recent = allMatches().slice(0, 10);
  const favorite = mainSoldier(all.made);
  const { level, have, need } = playerLevel();
  const medals = reachedOnes();
  host.innerHTML = `
    <button class="me-picture" aria-label="Change your picture"><span>Change picture</span></button>
    <div class="me-name"></div>
    <div class="me-level"><b>Level ${level}</b><small>${have} of ${need} points</small><i><i style="width:${(100 * have) / need}%"></i></i></div>
    ${all.played ? `<dl class="me-facts">
      <div><dt>Matches</dt><dd>${number(all.played)}</dd></div>
      <div><dt>Wins</dt><dd>${number(all.won)}</dd></div>
      <div><dt>Time played</dt><dd>${duration(all.seconds)}</dd></div>
      <div><dt>Best streak</dt><dd>${count(all.bestStreak, 'win')}</dd></div>
    </dl>` : '<p class="me-hello">This is you. Click the picture or the name to change them.</p>'}
    ${recent.length ? `<h3>Last matches</h3><div class="me-form">${recent.map((m) =>
      `<button class="${m.result}" data-id="${m.id}" aria-label="${RESULT_NAMES[m.result]}, ${dayName(m.at)}" data-tip="${RESULT_NAMES[m.result]}, ${MODE_NAMES[m.mode]}, ${rivals(m)}. ${dayName(m.at)}"></button>`).join('')}</div>` : ''}
    ${medals.length ? `<h3>Milestones<button class="link-btn">${medals.length} of ${MILESTONES.length}</button></h3><div class="me-medals">${medals.slice(0, 7).map((x) =>
      `<span data-tip="${x.name}: ${x.goal}">${medal(x, 34)}</span>`).join('')}</div>` : ''}
    ${favorite === null ? '' : `<div class="me-favorite"><span></span><p>Favorite soldier<b>${UNIT_STATS[favorite].name}</b></p></div>`}
    ${all.played ? '<footer></footer>' : ''}`;
  if (all.played) foot(host.querySelector('footer')!);
  const picture = host.querySelector<HTMLElement>('.me-picture')!;
  picture.prepend(pictureEl(myPicture(), 156));
  picture.addEventListener('click', () => menu.open('collection', 'pictures'));
  if (favorite !== null) host.querySelector('.me-favorite span')!.append(portrait(favorite, colorsOf(recent[0])[0], 52));
  host.querySelectorAll<HTMLElement>('.me-form button').forEach((b) => b.addEventListener('click', () => menu.open('match', b.dataset.id)));
  host.querySelector('h3 .link-btn')?.addEventListener('click', () => menu.open('profile', 'milestones'));
  nameRow(host.querySelector('.me-name')!, menu);
}

function nameRow(host: HTMLElement, menu: Menu): void {
  host.innerHTML = `<button aria-label="Change your name" data-tip="Change your name"><h2></h2>${icon('edit')}</button>`;
  host.querySelector('h2')!.textContent = playerName();
  host.querySelector('button')!.addEventListener('click', () => {
    host.innerHTML = `<form><input class="text-field" maxlength="${MAX_NAME}" autocomplete="nickname" spellcheck="false" aria-label="Your name"><button class="ghost-btn">Save</button></form>`;
    const field = host.querySelector('input')!;
    field.value = typedName();
    field.placeholder = nickname();
    field.focus();
    field.select();
    const done = () => {
      nameRow(host, menu);
      host.querySelector('button')!.focus();
    };
    host.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      rename(field.value);
      done();
      menu.refresh();
    });
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation(); // Esc leaves the field, not the page
      done();
    });
  });
}

// ------------------------------------------------------------------ the matches

function matchRow(m: MatchRecord): HTMLElement {
  const b = document.createElement('button');
  b.className = `history-row ${m.result}`;
  b.dataset.id = m.id;
  b.innerHTML = `
    <span class="row-unit"></span>
    <span class="row-result"><b>${RESULT_NAMES[m.result]}</b><small>${m.result === 'left' ? 'Not finished' : `${ordinal(m.place)} of ${m.teams}`}</small></span>
    <span class="row-mode"><b>${MODE_NAMES[m.mode]}</b><small>${rivals(m)}</small></span>
    <span class="row-shape">${armyShape(m.shape)}</span>
    <span class="row-num"><b>${number(m.stats.kills)}</b><small>kills</small></span>
    <span class="row-num"><b>${number(m.stats.losses)}</b><small>lost</small></span>
    <span class="row-num"><b>${fmtTime(m.clock)}</b><small>${timeOfDay(m.at)}</small></span>
    ${icon('next')}`;
  const unit = mainSoldier(m.made) ?? UT.Trooper;
  b.querySelector('.row-unit')!.append(portrait(unit, m.result === 'left' ? '#6d7682' : colorsOf(m)[0], 52));
  return b;
}

function matches(host: HTMLElement, menu: Menu, redraw: () => void): void {
  const list = allMatches().filter((m) => kept(m) && (view.result === 'all' || m.result === view.result));
  const el = document.createElement('div');
  el.className = 'match-list';
  let day = '';
  for (const m of list.slice(0, view.rows)) {
    const name = dayName(m.at, true);
    if (name !== day) {
      const same = list.filter((o) => dayName(o.at, true) === name);
      const wins = same.filter((o) => o.result === 'won').length;
      el.insertAdjacentHTML('beforeend', `<h3>${name}<small>${count(same.length, 'match', 'matches')}, ${count(wins, 'win')}</small></h3>`);
      day = name;
    }
    el.append(matchRow(m));
  }
  if (!list.length) el.innerHTML = '<p class="no-rows">No match fits this choice.</p>';
  el.addEventListener('click', (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('.history-row')?.dataset.id;
    if (id) menu.open('match', id);
  });
  host.append(el);
  if (list.length > view.rows) {
    const more = document.createElement('button');
    more.className = 'ghost-btn';
    more.textContent = `Show ${Math.min(PAGE, list.length - view.rows)} more`;
    more.addEventListener('click', () => {
      view.rows += PAGE;
      redraw();
    });
    host.append(more);
  }
}

// ------------------------------------------------------------------ the statistics

const BESTS: Record<Best['id'], { label: string; value: (m: MatchRecord) => string }> = {
  kills: { label: 'Most kills', value: (m) => number(m.stats.kills) },
  army: { label: 'Largest army', value: (m) => count(m.stats.army, 'soldier') },
  score: { label: 'Highest score', value: (m) => number(m.stats.score) },
  fastest: { label: 'Fastest win', value: (m) => fmtTime(m.clock) },
  longest: { label: 'Longest match', value: (m) => fmtTime(m.clock) },
};

function statistics(host: HTMLElement, menu: Menu): void {
  const list = allMatches().filter(kept);
  const all = careerOf(list);
  const decided = all.places.reduce((a, b) => a + b, 0);
  const modes = view.mode === 'all' ? MODES_LIST : [view.mode];
  const levels = Object.keys(LEVEL_NAMES) as Difficulty[];
  const tile = (label: string, value: string, note = '') => `<div class="stat-tile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
  host.insertAdjacentHTML('beforeend', `
    <div class="stat-row">
      ${tile('Wins', `${number(all.won)} of ${number(decided)}`, all.streak > 1 ? `${all.streak} in a row right now` : `Best streak: ${count(all.bestStreak, 'win')}`)}
      ${tile('Enemies killed', number(all.kills), all.losses ? `${(all.kills / all.losses).toFixed(1)} for every soldier you lost` : '')}
      ${tile('Buildings destroyed', number(all.bunkers))}
      ${tile('Time in matches', duration(all.seconds), all.left ? `${count(all.left, 'match', 'matches')} left early` : '')}
    </div>
    <section class="plate"><h3>How your matches ended</h3>
      <div class="places">${all.places.map((n, i) => (n ? `<i class="p${i + 1}" style="flex-grow:${n}">${n}</i>` : '')).join('')}</div>
      <div class="places-key">${all.places.map((_, i) => `<span><i class="p${i + 1}"></i>${ordinal(i + 1)} place</span>`).join('')}</div>
    </section>
    <section class="plate"><h3>Against the computer</h3>
      <div class="ladder">${modes.map((mode) => `<div class="ladder-row">${boardPicture(mode)}<b>${MODE_NAMES[mode]}</b>${levels.map((level) => {
        const { won, played } = against(list, mode, level);
        return `<div class="rung${won ? ' won' : played ? '' : ' new'}"><span>${LEVEL_NAMES[level]}${won ? icon('yes') : ''}</span><small>${played ? `${won} of ${count(played, 'match', 'matches')} won` : 'Not played yet'}</small></div>`;
      }).join('')}</div>`).join('')}</div>
    </section>
    <section class="plate" id="stat-units"><h3>Your soldiers</h3>
    </section>
    <section class="plate"><h3>Personal bests</h3>
      <div class="bests">${bestsOf(list).map(({ id, match }) => `<button data-id="${match.id}"><span>${BESTS[id].label}</span><b>${BESTS[id].value(match)}</b><small>${MODE_NAMES[match.mode]}, ${rivals(match)}</small><small>${dayName(match.at)}</small></button>`).join('')}</div>
    </section>`);
  host.querySelector('#stat-units')!.append(unitBars(all.made, all.killed, colorsOf(list[0])[0], 'Enemies of this kind you killed'));
  host.querySelectorAll<HTMLElement>('.bests button').forEach((b) => b.addEventListener('click', () => menu.open('match', b.dataset.id)));
}

// ------------------------------------------------------------------ the page

function empty(host: HTMLElement, menu: Menu): void {
  host.innerHTML = `<div class="plate first-match">
    <div class="first-units"></div>
    <h2>Your first match will show up here</h2>
    <p class="muted">See how your army grew, what turned the fight, and how you compare with the others. Every match you play is kept.</p>
    <button class="big-btn">Play a match</button>
    <p class="muted small">Played before in another browser? <button class="link-btn">Load a copy of your profile</button></p></div>`;
  host.querySelector('.first-units')!.append(...RING_SPAWN.map((t) => portrait(t, playerLook('teams').colors[0], 96)));
  host.querySelector('.big-btn')!.addEventListener('click', () => menu.home());
  host.querySelector('.link-btn')!.addEventListener('click', () => openCopy(menu));
  milestoneGroups(host, menu, ['First steps']);
}

addPage({
  id: 'profile',
  title: 'Profile',
  tab: 30,
  mount(host, { menu, arg }) {
    if (arg && String(arg) in TABS) Object.assign(view, { tab: arg, scroll: 0 });
    host.innerHTML = '<div class="profile"><aside class="plate me-card"></aside><div class="profile-main"></div></div>';
    const main = host.querySelector<HTMLElement>('.profile-main')!;
    const foot = copyFoot(menu);
    const draw = () => {
      const list = allMatches();
      card(host.querySelector('.me-card')!, careerOf(list), menu, foot);
      if (!list.length) return empty(main, menu);
      main.innerHTML = `<div class="profile-bar"><div class="profile-tabs" role="tablist">${Object.entries(TABS).map(([id, name]) =>
        `<button role="tab" data-tab="${id}" aria-selected="${view.tab === id}">${name}</button>`).join('')}</div></div>`;
      const pick = (change: Partial<typeof view>) => {
        Object.assign(view, { rows: PAGE }, change);
        draw();
      };
      main.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.addEventListener('click', () => pick({ tab: b.dataset.tab as Tab })));
      const bar = main.querySelector('.profile-bar')!;
      if (view.tab === 'milestones') {
        bar.insertAdjacentHTML('beforeend', milestoneCount());
        return milestoneGroups(main, menu);
      }
      const both = new Set(list.map((m) => m.mode)).size > 1;
      if (!both) view.mode = 'all';
      if (both) bar.append(choices('Mode', view.mode, [['all', 'All modes'], ...MODES_LIST.map((m): [Mode, string] => [m, MODE_NAMES[m]])], (mode) => pick({ mode })));
      if (view.tab === 'stats') return statistics(main, menu);
      const results = (Object.keys(RESULT_NAMES) as Result[]).filter((r) => list.some((m) => m.result === r));
      if (results.length > 1) bar.append(choices('Result', view.result, [['all', 'All results'], ...results.map((r): [Result, string] => [r, RESULT_NAMES[r]])], (result) => pick({ result })));
      else view.result = 'all';
      matches(main, menu, draw);
    };
    draw();
    const scroller = host.parentElement!;
    scroller.scrollTop = view.scroll;
    view.scroll = 0;
    const stops = [onMatchesChange(draw), onCollectionChange(draw), onMilestonesChange(draw)];
    return () => {
      stops.forEach((stop) => stop());
      view.scroll = scroller.scrollTop;
    };
  },
});
