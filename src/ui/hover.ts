import { CRYSTALS, MAP, NUKE, RING_NAMES, RING_SPAWN, ST, STRUCT_STATS, TILE, TIPS, UNIT_STATS, WATCHTOWER } from '../config';
import type { Game } from '../game';
import { kbd } from '../settings/keys';
import { uiScale } from '../settings/uiScale';
import { bayAt, ringAt } from '../sim/map';

/** What the player is pointing at, in one or two short lines, or null for plain ground. */
export function describeAt(g: Game, x: number, y: number): string | null {
  const w = g.world;
  if (x < 0 || y < 0 || x >= MAP.size || y >= MAP.size) return null;
  const whose = (o: number) => (o === g.human ? 'yours' : w.allied(o, g.human) ? `${g.playerName(o)}, your partner` : `${g.playerName(o)}, enemy`);
  const u = w.units.find((v) => v.alive && Math.hypot(v.x - x, v.y - y) <= v.radius + 0.4 && g.unitDrawn(v.id) && !g.unitSensorOnly(v.id));
  // no card over the player's own soldiers: the mouse rests there all the time during a fight
  if (u) return u.owner === g.human ? null : `<b>${u.elite ? 'Elite ' : ''}${UNIT_STATS[u.type].name}</b> (${whose(u.owner)})`;
  const s = w.structures.find((b) => b.alive && Math.abs(b.x - x) <= b.half && Math.abs(b.y - y) <= b.half && g.structVisibility(b.id) > 0);
  if (s) {
    const what = s.type === ST.Bunker ? `Makes ${UNIT_STATS[RING_SPAWN[s.ring]].plural}, because of the tile it stands on.` : STRUCT_STATS[s.type].blurb;
    return `<b>${s.elite ? 'Elite ' : ''}${STRUCT_STATS[s.type].name}</b> (${whose(s.owner)})<br>${what}`;
  }
  const c = w.crystals.find((k) => Math.hypot(k.x - x, k.y - y) < 2 && g.isVisibleAt(k.x, k.y));
  if (c) return `<b>${CRYSTALS[c.kind].name}</b><br>Walk a soldier over it for +${CRYSTALS[c.kind].value} minerals.`;
  const mid = MAP.size / 2;
  if (Math.hypot(x - mid, y - mid) < 3) {
    return `<b>Watchtower</b><br>Stand soldiers within ${Math.round(WATCHTOWER.captureRadius)} steps, without enemies near, and you see the whole center.`;
  }
  if (bayAt(x, y) >= 0) return '<b>Corner bay</b><br>Nobody can walk or build here. Upgrades are on key ' + kbd('upgrades') + '.';
  const tx = (Math.floor(x / TILE) + 0.5) * TILE;
  const ty = (Math.floor(y / TILE) + 0.5) * TILE;
  if (Math.hypot(x - tx, y - ty) > TIPS.symbolRadius) return null;
  const ring = ringAt(x, y);
  const unit = UNIT_STATS[RING_SPAWN[ring]];
  return `<b>${RING_NAMES[ring]}</b><br>A bunker built here makes <b>${unit.plural}</b>. ${unit.blurb}`;
}

/** Shows `describeAt` in the HUD tooltip once the mouse rests on the board. */
export class HoverCard {
  private x = 0;
  private y = 0;
  private since = 0;
  private overBoard = false;
  private shown = false;

  constructor(private g: Game, private tooltip: HTMLElement, private enabled: () => boolean) {
    window.addEventListener('mousemove', (e) => {
      // a resting hand trembles: only a real move starts over
      if (Math.hypot(e.clientX - this.x, e.clientY - this.y) < 4) return;
      this.x = e.clientX;
      this.y = e.clientY;
      this.since = 0;
      this.overBoard = (e.target as HTMLElement).id === 'game';
      this.hide();
    });
    window.addEventListener('mousedown', () => {
      this.since = -1;
      this.hide();
    });
  }

  private hide(): void {
    if (this.shown) this.tooltip.classList.add('hidden');
    this.shown = false;
  }

  update(dt: number): void {
    this.since += dt;
    if (this.shown || !this.overBoard || this.since < TIPS.hoverDelay || this.g.input.mode.kind !== 'normal' || !this.enabled()) return;
    const cam = this.g.cam;
    const html = describeAt(this.g, cam.wx(this.x), cam.wy(this.y));
    if (!html) return;
    this.shown = true;
    this.tooltip.innerHTML = html;
    this.tooltip.classList.remove('hidden');
    const k = uiScale();
    const x = this.x / k + 18;
    const y = this.y / k + 18;
    this.tooltip.style.left = `${Math.min(x, window.innerWidth / k - this.tooltip.offsetWidth - 8)}px`;
    this.tooltip.style.top = `${Math.min(y, window.innerHeight / k - this.tooltip.offsetHeight - 8)}px`;
  }
}

/** A warning for the spot under the mouse while placing a building or aiming a nuke, or ''. */
export function placementWarning(g: Game): string {
  const m = g.input.mode;
  if (m.kind !== 'build' && m.kind !== 'nuke') return '';
  const [x, y] = g.input.mouseWorld();
  const w = g.world;
  if (m.kind === 'build') {
    const time = STRUCT_STATS[m.struct].buildTime;
    if (!time) return '';
    const near = w.units.filter((u) => u.alive && !w.allied(u.owner, g.human) && Math.hypot(u.x - x, u.y - y) < TIPS.dangerRadius && w.unitVisibleTo(g.human, u)).length;
    return near >= TIPS.dangerUnits ? `Enemies are close. It takes ${time} seconds to build, and they will shoot it.` : '';
  }
  const own = w.units.filter((u) => u.alive && u.inside < 0 && w.allied(u.owner, g.human) && Math.hypot(u.x - x, u.y - y) < NUKE.radius).length;
  if (own) return `${own} of your side ${own === 1 ? 'is' : 'are'} in the circle.`;
  const bunker = w.structures.some((s) => s.alive && s.type === ST.Bunker && Math.hypot(s.x - x, s.y - y) < s.half + 2 && g.structVisibility(s.id) > 0);
  return bunker ? `A bunker loses only ${Math.round((100 * NUKE.structDamage) / STRUCT_STATS[ST.Bunker].hp)}% of its health. Nukes are for armies.` : '';
}

