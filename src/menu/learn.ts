import { RING_NAMES, RING_SPAWN, UNIT_STATS } from '../config';
import { withKeys } from '../settings/keys';
import { tips } from '../settings/list';
import { startTutorial, tutorialDone } from '../tutorial';
import { icon } from '../ui/icons';
import { addPage } from './pages';

/** Every control, for the menu of a match and the How to play page. */
export const controls = (): string => withKeys(`
  <div class="keys">
    <div>{army} Select all army units</div>
    <div>{bunkers} Select all bunkers</div>
    <div>{builder} Select builder</div>
    <div>{upgrades} Upgrades</div>
    <div><b>Right-click</b> Move / attack target / set rally</div>
    <div>{attack} + <b>left-click</b> Attack-move, {move} + <b>left-click</b> Move</div>
    <div><b>Click</b> or <b>drag a box</b> Select, <b>Shift</b> adds or takes away</div>
    <div><b>Double-click</b> or <b>Ctrl + click</b> Everyone of that type in view</div>
    <div>{stop} Stop, {hold} Hold position, {patrol} Patrol</div>
    <div><b>Hold Shift</b> Plan several stops, also for rally points</div>
    <div>{howitzers} Select Howitzers, {deploy} Deploy or pack up</div>
    <div><b>Right-click your bunker</b> Soldiers go inside and shoot out</div>
    <div><b>Double-tap</b> {army} {bunkers} {builder} Jump there, again: the next place</div>
    <div>{center} Center on selection, again: the next place</div>
    <div><b>Ctrl</b> + {own1} to {own5} Make your own group, <b>Shift</b> adds to it</div>
    <div>{left} {right} {up} {down} / screen edge / minimap: camera</div>
    <div><b>Mouse wheel</b> or {zoomIn} {zoomOut} Zoom, <b>middle button</b> drag the map</div>
    <div><b>Minimap right-click</b> Order there</div>
    <div><kbd>Alt</kbd> + <b>click</b> Show your partner where to attack or defend. Hold and drag for more</div>
    <div>{board} Scoreboard, or next unit type</div>
    <div><kbd>Esc</kbd> Menu, {mute} Sound, <kbd>F3</kbd> Frame rate</div>
  </div>
  <h3>Builder (press {builder})</h3>
  <div class="keys">
    <div>{build0} Bunker</div><div>{build1} Supply cache</div>
    <div>{build2} Sensor tower</div><div>{build3} Shield tower</div>
    <div>{build4} Sentry turret</div><div>{build5} Howitzer</div>
    <div>{nuke} Nuke</div><div>{repair} or <b>right-click</b> a building: repair</div>
  </div>
  <h3>Bunkers (press {bunkers}) and upgrades (press {upgrades})</h3>
  <div class="keys">
    <div>The buttons at the bottom right show their keys. Change any key in Settings, under Hotkeys</div>
    <div><b>Right-click an upgrade</b> to keep buying it automatically</div>
  </div>`);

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
      <section class="plate"><h3>Controls</h3>${controls()}</section></div>`;
    game.hud!.fillIcons(host);
    host.querySelector('#tut-btn')!.addEventListener('click', () => startTutorial(game));
    host.querySelector('#tips-box')!.addEventListener('change', (e) => tips.set((e.target as HTMLInputElement).checked));
  },
});
