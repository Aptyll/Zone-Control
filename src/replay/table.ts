import type { Game } from '../game';
import { TEAM_INK } from '../render/palette';
import type { World } from '../sim/world';
import { escapeHtml, number } from '../ui/format';
import { RESOURCE_ICONS, icon } from '../ui/icons';
import { text } from '../ui/parts';
import { EVERYONE, type Replay } from './replay';

type Row = World['players'][number];

/** The columns, in the order of the original's team panel, and at the end what they came to. */
const COLUMNS: Array<{ id: string; icon: string; tip: string; of: (p: Row) => number; gap?: boolean }> = [
  { id: 'armor', icon: icon('armor'), tip: 'Armor of the soldiers', of: (p) => p.level('armor') },
  { id: 'weapons', icon: icon('weapons'), tip: 'Damage', of: (p) => p.level('weapons') },
  { id: 'range', icon: icon('range'), tip: 'Range', of: (p) => p.level('range') },
  { id: 'regen', icon: icon('regen'), tip: 'Healing', of: (p) => p.level('regen') },
  { id: 'speed', icon: icon('speed'), tip: 'Speed', of: (p) => p.level('speed') },
  { id: 'bunkers', icon: icon('bunker'), tip: 'Bunkers', of: (p) => p.bunkerCount, gap: true },
  { id: 'nukes', icon: icon('nuke'), tip: 'Nukes', of: (p) => p.nukes },
  { id: 'minerals', icon: RESOURCE_ICONS.minerals, tip: 'Minerals to spend', of: (p) => p.minerals },
  { id: 'army', icon: RESOURCE_ICONS.soldiers, tip: 'Soldiers', of: (p) => p.supplyUsed },
  { id: 'score', icon: icon('scores'), tip: 'Score: all minerals won from kills and crystals', of: (p) => p.stats.score },
];

/**
 * Everybody's upgrades side by side, beside the minimap. It answers why somebody won a fight: in every column the highest
 * number is white, and nothing at all is dark. The scores are here too, so no name stands on the screen twice. A click on a
 * name shows what that player saw.
 */
export class ReplayTable {
  private readonly root = document.createElement('div');

  constructor(private readonly g: Game, parent: HTMLElement, private readonly name: (player: number) => string) {
    this.root.id = 'replay-table';
    this.root.hidden = true;
    parent.append(this.root);
    this.root.addEventListener('pointerdown', (e) => {
      const row = (e.target as HTMLElement).closest<HTMLElement>('[data-eye]');
      if (!row || e.button !== 0) return;
      e.preventDefault();
      g.audio?.click();
      const player = Number(row.dataset.eye);
      g.replayEye(g.replay!.eye === player ? EVERYONE : player);
      this.update();
    });
  }

  open(r: Replay | null): void {
    this.root.hidden = !r;
    if (!r) return;
    const { players } = r.world;
    const names = players.map((p) => escapeHtml(this.name(p.id)));
    const head = COLUMNS.map((c) => `<th data-col="${c.id}" class="${c.gap ? 'gap' : ''}" data-tip="${c.tip}">${c.icon}</th>`).join('');
    const cells = COLUMNS.map((c) => `<td data-col="${c.id}" class="${c.gap ? 'gap' : ''}"></td>`).join('');
    const teams = [...new Set(players.map((p) => p.team))].map((t) => players.filter((p) => p.team === t));
    this.root.innerHTML = `<div class="slab"><table><thead><tr><td data-eye="${EVERYONE}" data-tip="See the whole board">${icon('eye')}<span>Everyone</span></td>${head}</tr></thead>
      ${teams.map((team) => `<tbody>${team.map(({ id }) => `<tr data-eye="${id}" style="--c:${TEAM_INK[id]}"><td data-tip="See only what ${names[id]} saw">${icon('eye')}<span>${names[id]}</span></td>${cells}</tr>`).join('')}</tbody>`).join('')}</table></div>`;
    this.root.classList.toggle('single', teams.every((team) => team.length === 1));
  }

  /** Ten times a second, and after a click. */
  update(): void {
    const { replay: r } = this.g;
    if (!r) return;
    const { players } = r.world;
    const most = COLUMNS.map((c) => Math.max(...players.map((p) => (p.alive ? c.of(p) : 0))));
    const largest = COLUMNS.map((c) => Math.max(...players.map(c.of)));
    for (const row of this.root.querySelectorAll<HTMLElement>('[data-eye]')) {
      const id = Number(row.dataset.eye);
      row.classList.toggle('on', id === r.eye);
      if (id < 0) continue;
      const p = players[id];
      row.classList.toggle('out', !p.alive);
      COLUMNS.forEach((c, i) => {
        const cell = row.children[i + 1];
        const has = p.alive || c.id === 'score'; // that is what stays of somebody who is out
        const n = has ? c.of(p) : 0;
        text(cell, has ? number(n, largest[i]) : '');
        cell.classList.toggle('most', p.alive && n > 0 && n === most[i]);
        cell.classList.toggle('none', n === 0);
      });
    }
  }
}
