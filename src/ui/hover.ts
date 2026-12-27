import { CONTROLS, CRYSTALS, MAP, RING_SPAWN, ST, STRUCT_STATS, TILE, TIPS, UNIT_STATS, WATCHTOWER } from '../config';
import type { Game } from '../game';
import { structureAt, unitAt } from '../input/pick';
import { FEEDBACK } from '../render/feedback';
import { TEAM_INK } from '../render/palette';
import { kbd } from '../settings/keys';
import type { Structure, Unit } from '../sim/entities';
import { bayAt, ringAt } from '../sim/map';
import { called } from './doing';
import { escapeHtml } from './format';
import { markRead, timesRead } from './learned';
import { cardHead } from './parts';
import { sumUp } from './strength';
import type { Tooltip } from './tooltip';

/** One or two short lines about a thing on the board. */
interface Card {
  html: string;
  /** What it is about, from edge to edge in world units. It stands beside that. A big area without edges has none, and the card stands at the mouse. */
  of?: Area;
  /** What it teaches. It is not shown any more once the player has read it a few times. Enemy soldiers have none: how strong they are changes. */
  id?: string;
}

interface Area { left: number; right: number; top: number; bottom: number }

/** The square around a place, `half` to each side and `rise` further up. */
const around = (x: number, y: number, half: number, rise = 0): Area => ({ left: x - half, right: x + half, top: y - half - rise, bottom: y + half });

/** The name of something, and whose it is in their color. */
const head = (g: Game, thing: Unit | Structure, name: string): string => {
  const whose = g.mine(thing.owner) && !g.replay ? 'Yours' : [g.playerName(thing.owner), g.sideOf(thing.owner)].filter(Boolean).join(', ');
  return `${cardHead(`${thing.elite ? 'Elite ' : ''}${name}`)}<div class="tip-side" style="color:${TEAM_INK[thing.owner]}">${escapeHtml(whose)}</div>`;
};

/** What the player is pointing at, or null for plain ground. */
export function describeAt(g: Game, x: number, y: number): Card | null {
  const w = g.world;
  if (x < 0 || y < 0 || x >= MAP.size || y >= MAP.size) return null;
  const u = unitAt(g, x, y, CONTROLS.reach.near, (v) => g.unitDrawn(v.id) && !g.unitSensorOnly(v.id));
  // no card over the player's own soldiers: the mouse rests there all the time during a fight. Over the partner's there is one until it is known
  if (u) return g.mine(u.owner) || u === g.looked ? null : { id: g.world.allied(u.owner, g.human) ? `partner${u.type}` : undefined, html: `${head(g, u, UNIT_STATS[u.type].name)}${sumUp(g, u).replace(/\.?$/, '.')}`, of: around(u.x, u.y, u.radius, g.view.unitRise(u.type) / g.cam.ky) };
  const s = structureAt(g, x, y);
  if (s) {
    if (s === g.looked || (g.selStructs.size === 1 && g.selStructs.has(s.id))) return null; // the console says it already
    const what = s.type === ST.Bunker ? `Makes ${UNIT_STATS[RING_SPAWN[s.ring]].plural}, because of the tile it stands on.` : STRUCT_STATS[s.type].blurb;
    return { id: `struct${s.type}`, html: head(g, s, called(s)) + what, of: around(s.x, s.y, s.look + FEEDBACK.buildingGap, g.view.roofRise(s) / g.cam.ky) };
  }
  const c = w.crystals.find((k) => Math.hypot(k.x - x, k.y - y) < 2 && g.isVisibleAt(k.x, k.y));
  if (c) return { id: 'crystal', html: `${cardHead(CRYSTALS[c.kind].name, '', `<i class="gem"></i>+${CRYSTALS[c.kind].value}`)}Walk a soldier over it to pick it up.`, of: around(c.x, c.y, 1) };
  const mid = MAP.size / 2;
  if (Math.hypot(x - mid, y - mid) < 3) {
    return { id: 'watchtower', html: `${cardHead('Watchtower')}Stand soldiers within ${Math.round(WATCHTOWER.captureRadius)} steps, without enemies near, and you see the whole center.`, of: around(mid, mid, 3) };
  }
  if (bayAt(x, y) >= 0) return { id: 'bay', html: `${cardHead('Corner bay')}Nobody can walk or build here. Upgrades are on key ${kbd('upgrades')}.` };
  const tx = (Math.floor(x / TILE) + 0.5) * TILE;
  const ty = (Math.floor(y / TILE) + 0.5) * TILE;
  if (Math.hypot(x - tx, y - ty) > TIPS.symbolRadius) return null;
  const ring = ringAt(x, y);
  const unit = UNIT_STATS[RING_SPAWN[ring]];
  const what = unit.blurb.replace(/, from bunkers[^.]*/, ''); // the heading says that already
  return { id: `ring${ring}`, html: `${cardHead(`${unit.name} tile`)}A bunker here makes <b>${unit.plural}</b>.<br>${what}`, of: around(tx, ty, TIPS.symbolRadius / 2) };
}

/**
 * Shows `describeAt` in the HUD tooltip once the mouse rests on the board, and only while that is still under it. **One move,
 * one card**: the player has to go there. After an order, a jump of the camera or a card that went away, the mouse rests for
 * a long time while soldiers walk and fight under it, and a card for each of them would hide the fight.
 */
export class HoverCard {
  /** The mouse. */
  x = 0;
  y = 0;
  /** Real seconds the mouse has rested on the same part of the board, or since the card appeared. */
  private since = 0;
  /** Real seconds since the mouse moved, and whether that move still waits for its card. */
  private still = 0;
  private asks = false;
  private overBoard = false;
  private shown: Card | null = null;
  private read = false;
  private view = '';
  /** What was said about enemy soldiers, and when. */
  private told = new Map<string, number>();
  private clock = 0;

  /** `words` is where the console talks, above its tabs. No card covers that or anything below it. */
  constructor(private g: Game, private tooltip: Tooltip, private words: HTMLElement, private enabled: () => boolean) {
    window.addEventListener('mousemove', (e) => {
      // a resting hand trembles: only a real move starts over
      if (Math.hypot(e.clientX - this.x, e.clientY - this.y) < 4) return;
      this.x = e.clientX;
      this.y = e.clientY;
      this.since = this.still = 0;
      this.asks = true;
      this.overBoard = (e.target as HTMLElement).id === 'game';
      this.hide();
    });
    window.addEventListener('mousedown', () => {
      this.asks = false;
      this.hide();
    });
  }

  private hide(): void {
    if (this.shown) this.tooltip.offBoard();
    this.shown = null;
  }

  update(dt: number): void {
    this.clock += dt;
    this.since += dt;
    this.still += dt;
    const { cam } = this.g;
    const view = `${cam.x} ${cam.y} ${cam.zoom}`;
    if (view !== this.view) {
      this.view = view;
      this.since = 0;
      if (this.still > TIPS.hoverDelay) this.asks = false; // the mouse rests, but the picture moves under it
      return this.hide();
    }
    if (!this.shown && (!this.asks || this.since < TIPS.hoverDelay)) return;
    const card = this.overBoard && this.g.input.mode.kind === 'normal' && this.enabled() ? this.card(cam.wx(this.x), cam.wy(this.y)) : null;
    if (this.shown) {
      if (card?.html !== this.shown.html) return this.hide(); // it walked away, or something else came
      if (this.read || this.since < TIPS.cardRead) return;
      this.read = true;
      if (card.id) markRead(card.id);
      else this.told.set(card.html, this.clock);
      return;
    }
    this.asks = false;
    if (card && this.tooltip.onBoard(card.html, this, card.of ? this.onScreen(card.of) : null, this.words, this.g.hud!.words)) {
      this.shown = card;
      this.read = false;
      this.since = 0;
    }
  }

  private onScreen({ left, right, top, bottom }: Area): Area {
    const { cam } = this.g;
    return { left: cam.sx(left), right: cam.sx(right), top: cam.sy(top), bottom: cam.sy(bottom) };
  }

  /** What is worth saying about this spot now. */
  private card(x: number, y: number): Card | null {
    const { g } = this;
    const card = describeAt(g, x, y);
    if (!card || card.html === this.shown?.html) return card; // read it to the end
    const inView = (fits: (u: Unit) => boolean) => g.world.units.some((u) => u.alive && fits(u) && g.onScreen(u.x, u.y));
    const shoots = (u: Unit) => g.mine(u.owner) && u.target >= 0;
    // how strong an enemy is helps in a fight, but once is enough: the card hides a part of it
    if (!card.id) return this.clock - (this.told.get(card.html) ?? -Infinity) < TIPS.again && inView(shoots) ? null : card;
    // nobody reads anything else then
    return timesRead(card.id) >= TIPS.reads || inView((u) => shoots(u) || (!g.world.allied(u.owner, g.human) && g.unitDrawn(u.id))) ? null : card;
  }
}
