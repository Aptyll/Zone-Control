import { UPGRADES, UT } from '../config';
import type { Game } from '../game';
import { TEAM_INK as TEAM } from '../render/palette';
import type { World } from '../sim/world';
import { escapeHtml } from '../ui/format';
import { text } from '../ui/parts';
import { steelSign } from '../ui/steelSigns';
import { Calm, activityOf, type Activity } from './activity';

/**
 * One slim line per partner at the top left, where the original has its team panel. It is only there while the partner
 * does something the player should know about.
 */
export class PartnerLine {
  private readonly root = document.createElement('button');
  private readonly calm = new Calm();
  private readonly does: HTMLElement;

  constructor(private readonly g: Game, readonly partner: number, parent: HTMLElement, private readonly name: () => string) {
    const { root } = this;
    root.className = 'mate';
    root.style.setProperty('--c', TEAM[partner]);
    root.innerHTML = `<b></b><span class="mate-army"><span data-icon="u0" data-steel="20"></span><i></i></span><span class="mate-does"></span>`;
    root.querySelector('[data-icon]')!.append(steelSign('trooper', 20));
    parent.append(root);
    this.does = root.querySelector('.mate-does')!;
    root.addEventListener('pointerover', () => { root.dataset.tip = teamCard(g, partner, name()); });
    root.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lookAt(g, partner, this.calm.shown);
    });
  }

  /** What the partner is doing, as the line says it. */
  get now(): Activity | null {
    return this.calm.shown;
  }

  update(dt: number): void {
    const { g, root, partner } = this;
    const w = g.world;
    const there = w.players[partner].alive && !g.mine(partner); // after a partner left, their army is the player's own
    const now = this.calm.update(there ? activityOf(w, partner, g.human) : null, dt);
    // what they just answered goes first: their soldiers need a moment to turn around, and until then the two would not agree
    const said = there && now?.kind !== 'threat' ? g.signals.said(partner) : null;
    root.classList.toggle('on', there && (now !== null || said !== null));
    root.classList.toggle('threat', now?.kind === 'threat');
    this.does.classList.toggle('slab', now?.kind === 'threat');
    text(root.querySelector('b'), this.name());
    text(root.querySelector('.mate-army i'), String(soldiers(w, partner)));
    const words = said !== null ? escapeHtml(said) : !now ? '' : now.kind === 'threat' ? 'Bunker under attack' : now.kind === 'help' ? 'Coming to you'
      : `${now.kind === 'attack' ? 'Attacking' : 'Fighting'} <i style="color:${TEAM[now.enemy]}">${escapeHtml(g.playerName(now.enemy))}</i>`;
    // the words stay while the line fades out
    if (words && this.does.dataset.is !== words) this.does.innerHTML = this.does.dataset.is = words;
  }
}

const soldiers = (w: World, player: number) => w.units.filter((u) => u.alive && u.owner === player && u.type !== UT.Builder && u.type !== UT.Howitzer).length;

/** Moves the camera to what a partner is doing, or to their army, or home. */
export function lookAt(g: Game, partner: number, now: Activity | null = null): void {
  const at = now ?? armyAt(g.world, partner);
  if (at) g.cam.look(at.x, at.y);
}

/** Where most of a player's soldiers are. New ones on their way there do not count for much. Without soldiers, a building. */
export function armyAt(w: World, player: number): { x: number; y: number } | null {
  const own = w.units.filter((u) => u.alive && u.owner === player && u.inside < 0 && u.type !== UT.Builder);
  if (!own.length) return w.structures.find((s) => s.alive && s.owner === player) ?? null;
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];
  return { x: middle(own.map((u) => u.x)), y: middle(own.map((u) => u.y)) };
}

/** What the original's team panel lists for both partners, side by side. Rows where nobody has anything are left out. */
export function teamCard(g: Game, partner: number, name: string): string {
  const w = g.world;
  const both = [w.players[g.human], w.players[partner]];
  const guns = (player: number) => w.units.filter((u) => u.alive && u.owner === player && u.type === UT.Howitzer).length;
  const rows: Array<[label: string, mine: number, theirs: number]> = [
    ['Soldiers', soldiers(w, both[0].id), soldiers(w, both[1].id)],
    ['Howitzers', guns(both[0].id), guns(both[1].id)],
    ['Bunkers', both[0].bunkerCount, both[1].bunkerCount],
    ['Minerals', both[0].minerals, both[1].minerals],
    ['Nukes', both[0].nukes, both[1].nukes],
    ...UPGRADES.filter((u) => u.maxLevel > 1).map((u): [string, number, number] => [u.name, both[0].level(u.id), both[1].level(u.id)]),
    ['Soldiers lost', both[0].stats.losses, both[1].stats.losses],
  ];
  const head = both.map((p) => `<th style="color:${TEAM[p.id]}">${p.id === g.human ? 'You' : escapeHtml(name)}</th>`).join('');
  return `<table class="team-card"><tr><th></th>${head}</tr>${rows.filter(([, a, b]) => a || b).map(([label, a, b]) =>
    `<tr><td>${label}</td><td>${a}</td><td>${b}</td></tr>`).join('')}</table>${w.shares(partner, g.human) ? '<div>Shares control: you can command their army</div>' : ''}<span class="muted">Click to look there</span>`;
}
