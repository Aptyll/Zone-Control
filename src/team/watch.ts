import type { Game } from '../game';
import { TEAM_INK as TEAM } from '../render/palette';
import type { SignalKind } from '../sim/entities';
import { icon, type IconName } from '../ui/icons';
import { escapeHtml } from '../ui/format';
import { markup, text } from '../ui/parts';
import type { Activity } from './activity';
import { armyAt } from './line';
import { SIGNAL_WORDS } from './signals';

/** Times in seconds. */
export const WATCH = {
  /** The camera goes to the partner by itself this long after the fall, unless the player moves it first. */
  startAfter: 3,
  /** How quickly it catches up with the army it follows. */
  glide: 0.8,
};

/** Keeps the camera on an army until the player moves it. Zooming is fine. */
export class Follower {
  on = false;
  /** Seconds until it starts by itself, or -1. */
  private wait = -1;
  /** Where the camera was left. When it is somewhere else, the player moved it. */
  private left = { x: 0, y: 0, zoom: 0 };

  constructor(private readonly cam: Game['cam']) {}

  /** Starts by itself after a moment. */
  soon(seconds: number): void {
    this.on = false;
    this.wait = seconds;
    this.remember();
  }

  set(on: boolean): void {
    this.on = on;
    this.wait = -1;
    this.remember();
  }

  /** Every frame. `at` is what to look at, if there is anything. */
  update(dt: number, at: { x: number; y: number } | null): void {
    if (!this.on && this.wait < 0) return;
    const { cam, left } = this;
    if (cam.zoom === left.zoom && (cam.x !== left.x || cam.y !== left.y)) return this.set(false);
    if (this.on) {
      if (at) cam.approach(at.x, at.y, 1 - Math.exp(-dt / WATCH.glide));
    } else if ((this.wait -= dt) < 0) this.on = true;
    this.remember();
  }

  private remember(): void {
    const { x, y, zoom } = this.cam;
    this.left = { x, y, zoom };
  }
}

const SIGNALS: Array<[kind: SignalKind, sign: IconName, tip: string]> = [
  ['attack', 'attack', 'Click this, then an enemy bunker, on the map or the minimap.'],
  ['defend', 'hold', 'Click this, then a bunker of your team, on the map or the minimap.'],
];

/**
 * What is left to do for a player without bunkers: while a partner fights on, show them where to go or follow their
 * army, lead it instead if the partner is a computer, and always a way to leave. It stands where the tabs and the orders
 * were, which have nothing to command any more.
 */
export class WatchPanel {
  private readonly el = document.createElement('div');
  private readonly follower: Follower;
  private on = false;
  /** The partner who fights on, or -1. */
  private partner = -1;

  constructor(private readonly g: Game, parent: HTMLElement) {
    this.follower = new Follower(g.cam);
    this.el.id = 'watch';
    this.el.className = 'hidden';
    this.el.dataset.tips = ''; // tooltips stand above the panel
    this.el.innerHTML = `<p class="slab"><b></b><span></span></p><div class="watch-do">
      <button class="slab words" data-watch="command" data-tip="Their soldiers, bunkers and minerals listen to you from now on.">${icon('command')}Take command</button>
      ${SIGNALS.map(([kind, sign, tip]) => `<button class="slab words" data-watch="${kind}" data-tip="${tip}">${icon(sign)}${SIGNAL_WORDS[kind]}</button>`).join('')}
      <button class="slab words" data-watch="follow" data-tip="The picture stays with their army until you move it.">${icon('follow')}<span></span></button>
      <button class="slab words" data-watch="leave">${icon('leave')}Leave match</button></div>`;
    parent.querySelector('#selpanel')!.before(this.el); // team.css moves the one after it
    this.el.addEventListener('pointerdown', (e) => {
      const what = (e.target as HTMLElement).closest<HTMLElement>('[data-watch]')?.dataset.watch;
      if (!what) return;
      e.preventDefault();
      this.press(what);
    });
  }

  private press(what: string): void {
    const { g } = this;
    g.audio?.click();
    if (what === 'follow') this.follower.set(!this.follower.on);
    else if (what === 'leave') g.hud?.showEnd(-1, true);
    else if (what === 'command') this.takeCommand();
    else g.input.toggleSignal(what as SignalKind);
    this.show();
  }

  private takeCommand(): void {
    const { g } = this;
    const at = armyAt(g.world, this.partner);
    if (at && !g.inView(at.x, at.y)) g.cam.look(at.x, at.y); // whoever takes over an army wants to see it
    g.takeCommand();
  }

  /** Several times per second. */
  update(): void {
    const { g } = this;
    this.on = g.fallen && !g.scenario && !g.replay;
    const partner = this.on ? g.world.partners(g.human).find((p) => p.alive && !g.mine(p.id))?.id ?? -1 : -1;
    if (partner !== this.partner) {
      this.partner = partner;
      if (partner >= 0) this.follower.soon(WATCH.startAfter);
      else this.follower.set(false);
    }
    this.show();
  }

  private show(): void {
    const { g, el, partner } = this;
    // the soldiers of a partner who shares control can still be selected, and then their orders stand here
    const empty = !this.on || g.selection.size > 0 || g.selStructs.size > 0;
    el.classList.toggle('hidden', empty);
    if (empty) return;
    el.classList.toggle('alone', partner < 0);
    text(el.querySelector('p b'), partner >= 0 ? 'Your bunkers are gone' : g.world.partners(g.human).length ? 'Your team is out' : 'You are out');
    if (partner < 0) return;
    el.querySelector('[data-watch="command"]')!.classList.toggle('hidden', g.world.successor(g.human) < 0);
    const name = `<i style="color:${TEAM[partner]}">${escapeHtml(g.playerName(partner))}</i>`;
    const { mode } = g.input;
    markup(el.querySelector('p span')!, `${name} fights on. If ${name} wins, you win too.`);
    text(el.querySelector('[data-watch="follow"] span'), `Follow ${g.playerName(partner)}`);
    for (const b of el.querySelectorAll<HTMLElement>('[data-watch]')) {
      const what = b.dataset.watch;
      b.classList.toggle('on', what === 'follow' ? this.follower.on : mode.kind === 'signal' && mode.signal === what);
    }
  }

  /** Every frame. `doing` tells what a partner is up to. */
  frame(dt: number, doing: (partner: number) => Activity | null): void {
    if (this.partner >= 0) this.follower.update(dt, doing(this.partner) ?? armyAt(this.g.world, this.partner));
  }
}
