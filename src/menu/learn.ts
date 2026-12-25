import { RING_NAMES, RING_SPAWN, UNIT_STATS } from '../config';
import { tips } from '../settings/list';
import { startTutorial, tutorialDone } from '../tutorial';
import { icon } from '../ui/icons';
import { mountControls } from './controls';
import { addPage } from './pages';

addPage({
  id: 'learn',
  title: 'How to play',
  tab: 20,
  mount(host, { game }) {
    const rings = [0, 1, 2, 3].map((ring) => {
      const t = RING_SPAWN[ring];
      return `<div class="ring-tile r${ring}" data-tip="${RING_NAMES[ring]}: ${UNIT_STATS[t].blurb.replace(/"/g, '&quot;')}"><span class="ico" data-icon="u${t}"></span><b>${UNIT_STATS[t].plural}</b></div>`;
    }).join('<i>›</i>');
    host.innerHTML = `<div class="page-col">
      <section class="plate learn-tutorial">
        <div><h2>Learn by playing</h2><p>A short guided match: fight, grow your army, then win together with your partner. It takes about 3 minutes.</p></div>
        <button id="tut-btn" class="big-btn">${tutorialDone() ? 'Play it again' : 'Start tutorial'}</button>
      </section>
      <section class="plate"><h3>The idea</h3>
        <div class="goal-cards">
          <div class="goal-card">${icon('bunker')}<p>Your bunker makes soldiers <b>for free</b>, all the time.</p></div>
          <div class="goal-card"><span class="gem"></span><p>Kills pay <b>minerals</b>. Buy upgrades and more bunkers.</p></div>
          <div class="goal-card foe">${icon('destroy')}<p><b>Destroy every enemy bunker</b> to win.</p></div>
        </div>
        <div class="ring-strip"><span>Edge of the map</span>${rings}<span>Center: strongest</span></div>
        <label class="tips-toggle"><input type="checkbox" id="tips-box" ${tips.value ? 'checked' : ''}> Show tips during a match</label>
      </section>
      <section class="plate"><div></div><button id="change-keys" class="ghost-btn">Change keys</button></section></div>`;
    game.hud!.fillIcons(host);
    host.querySelector('#tut-btn')!.addEventListener('click', () => startTutorial(game));
    host.querySelector('#tips-box')!.addEventListener('change', (e) => tips.set((e.target as HTMLInputElement).checked));
    host.querySelector('#change-keys')!.addEventListener('click', () => game.hud!.settings.open('keys'));
    return mountControls(host.querySelector('.page-col > :last-child > div')!);
  },
});
