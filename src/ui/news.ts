import { wornBy } from '../collection/look';
import { ST, UT, type StructType, type UnitType } from '../config';
import type { Game } from '../game';
import { TEAM_HUD as TEAM, TEAM_INK } from '../render/palette';
import { withKeys } from '../settings/keys';
import { enoughDots, uiScale } from '../settings/uiScale';
import type { SignalKind, Structure } from '../sim/entities';
import { signalIcon } from '../team/wheel';
import { escapeHtml, headline, withNames } from './format';
import { icon, type IconName, STEEL } from './icons';
import { markRead, timesRead } from './learned';
import { picture, showsSoldier, structPicture, unitPicture, type PictureName } from './portraits';
import { steelSign } from './steelSigns';
import './news.css';

export type NoticeKind = 'info' | 'good' | 'warn' | 'bad' | 'big';

/** What a message is about, in its owner's color. It stands in front of the words, so most messages need no reading. */
export type Face = { picture: PictureName; color: string; ring?: number; skin?: string } | { icon: IconName; color: string } | { signal: SignalKind; color: string };
export const aboutBuilding = (type: StructType, owner: number): Face => ({ picture: structPicture(type), color: TEAM[owner] });
/** One that stands: a bunker has the sign of its soldiers on the roof. */
export const aboutStructure = (s: Structure): Face => ({ picture: structPicture(s.type, s.elite), color: TEAM[s.owner], ring: s.type === ST.Bunker ? s.ring : -1 });
export const aboutSoldier = (g: Game, type: UnitType, owner: number): Face => ({ picture: unitPicture(type), color: TEAM[owner], skin: wornBy(g, owner, type) });
export const aboutNuke = (owner: number): Face => ({ picture: 'nuke', color: TEAM[owner] });
/** A player is a soldier of theirs, as in the lobby. */
export const aboutPlayer = (g: Game, id: number): Face => aboutSoldier(g, UT.Trooper, id);
export const aboutSignal = (signal: SignalKind, from: number): Face => ({ signal, color: TEAM[from] });
export const sign = (name: IconName, color: string): Face => ({ icon: name, color });

export interface Place { x: number; y: number }

/** A key and what it does, at the end of a message. */
export interface Press { key: string; does: string }
export const MENU: Press = { key: 'Esc', does: 'menu' };

/** What else is known about a message. */
export interface About {
  /** Messages with the same key wait a while before they are told again. */
  key?: string;
  face?: Face;
  /** Where on the board it happened. */
  at?: Place;
  /** What to press now. A place out of sight has the key that goes there. */
  press?: Press;
  /** Whether it is still true. When not, it goes at once. */
  still?: () => boolean;
}

/**
 * Where pictures are shown, in HUD pixels. A soldier or a sign fills its place, so it is at least as wide as that is in the style
 * files. Anything else stands in the middle of it, with some air on all sides: this is the room it has.
 */
const PLACES = {
  news: { fills: 60, stands: [52, 38] }, tip: { fills: 80, stands: [62, 46] }, lesson: { fills: 138, stands: [98, 98] }, next: { fills: 104, stands: [94, 78] },
} as const;
export type PicturePlace = keyof typeof PLACES;
/** Real seconds a message stays. Trouble in a place that the player has not looked at since is told for longer. */
const STAY = { normal: 3.4, big: 4.7, trouble: 6.5, fade: 0.4 };
/** More would hide the battlefield. */
const MOST = 2;

export function drawFace(face: Face, place: PicturePlace = 'news'): Element {
  const { fills, stands: [width, height] } = PLACES[place];
  const e = document.createElement('span');
  e.className = 'notice-face';
  if ('picture' in face) {
    const soldier = showsSoldier(face.picture);
    e.dataset.of = soldier ? 'soldier' : 'building';
    e.append(soldier ? picture(face.picture, face.color, fills, face) : picture(face.picture, face.color, height, { ring: face.ring, wide: width / height, trim: true }));
  } else if ('icon' in face) {
    const steel = STEEL.find((name) => name === face.icon);
    e.style.color = face.color;
    if (steel) e.append(steelSign(steel, fills / 2)); // the same piece as on its key
    else e.innerHTML = icon(face.icon);
  } else {
    e.style.color = face.color;
    e.innerHTML = `<span class="signal-badge large">${signalIcon(face.signal)}</span>`;
  }
  return e;
}

/** One message on the screen. Saying it again keeps it there, counts it, and moves nothing. */
export class Message {
  readonly root = document.createElement('div');
  /** Where it happened, as long as the player has not looked there since: the newest first. */
  unseen: Place[] = [];
  private times = 0;
  private toldAt = 0;
  private words = document.createElement('p');
  private count = document.createElement('b');
  private key = document.createElement('kbd');
  private does = document.createElement('small');
  private wide = 0;
  private timers: number[] = [];
  private press?: Press;
  private still?: () => boolean;

  /** Keys in the `text` stand there as in `withKeys`, and players as in `named`. */
  constructor(readonly text: string, readonly kind: NoticeKind, name: (player: number) => string, { face, press, still }: About = {}) {
    this.press = press;
    this.still = still;
    this.root.className = `notice slab ${kind}`;
    if (face) this.root.append(drawFace(face));
    const [main, rest] = headline(text).map((part) => withNames(withKeys(escapeHtml(part)), name, TEAM_INK));
    // news have a heading and a line below it, like a tip. An answer is one line, and so is what somebody says
    this.words.innerHTML = `<strong>${main.replace(/\.$/, '<span>.</span>')}</strong>${rest && !main.endsWith(':') ? '<br>' : ''} ${rest}`;
    this.root.append(this.words, this.count, this.does);
    this.cap();
  }

  /** Something is wrong in a place that the player has not looked at. */
  get calls(): boolean {
    return this.unseen.length > 0 && (this.kind === 'warn' || this.kind === 'bad');
  }

  /** Says it, or says it again. `at` is a place the player does not see right now. */
  say(at?: Place): void {
    if (at) this.unseen.unshift(at);
    if (++this.times > 1) this.count.textContent = `×${this.times}`;
    this.stay();
  }

  /** Makes it as wide as its words, also when they stand in two lines, and as those beside it. It only grows, so nothing moves when the key or another message goes away. */
  fit(): void {
    const { root, words } = this;
    root.style.minWidth = words.style.width = '';
    const written = document.createRange();
    written.selectNodeContents(words);
    // an even number of pixels of the screen: it hangs from the middle, and its edges are to be sharp
    const k = uiScale();
    const even = (width: number) => enoughDots(width / k, (k * window.devicePixelRatio) / 2);
    words.style.width = `${even(written.getBoundingClientRect().width)}px`;
    this.wide = Math.max(this.wide, even(root.getBoundingClientRect().width));
    root.style.minWidth = `${this.wide}px`;
  }

  /** The player looked around: places they see now have done their job. */
  look(sees: (at: Place) => boolean): void {
    const called = this.calls;
    this.unseen = this.unseen.filter((p) => !sees(p));
    if (called && !this.calls) this.leaveIn(STAY.normal - (performance.now() - this.toldAt) / 1000);
  }

  /** Shows what to press: the key that takes the view there, or its own one, or none. Tells whether it needs more room than before. */
  cap(press = this.press): boolean {
    if (this.key.textContent === (press?.key ?? '')) return false;
    this.key.textContent = press?.key ?? '';
    this.does.replaceChildren(...(press ? [this.key, press.does] : []));
    return !!press;
  }

  stay(): void {
    this.toldAt = performance.now();
    this.leaveIn(this.calls ? STAY.trouble : this.kind === 'big' || this.kind === 'bad' ? STAY.big : STAY.normal);
  }

  private leaveIn(seconds: number): void {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.root.classList.remove('fade');
    this.timers = [
      window.setTimeout(() => this.root.classList.add('fade'), seconds * 1000),
      window.setTimeout(() => this.root.remove(), (seconds + STAY.fade) * 1000),
    ];
  }

  /** Goes away now. */
  leave(): void {
    this.still = undefined;
    this.leaveIn(0);
  }

  /** Goes away if it is not true any more. */
  check(): void {
    if (this.still && !this.still()) this.leave();
  }

  get gone(): boolean {
    return !this.root.isConnected;
  }
}

/**
 * Everything the match says in words. News of the match stands at the top of the screen, the newest first. An answer to
 * what the player just tried stands above the console, close to where they clicked, and there is only ever one.
 */
export class News {
  /** What is still showing, the newest first. */
  private list: Message[] = [];
  /** How far down the news reaches, in HUD pixels, or 0. What is drawn at the top edge of the battlefield stays below it. */
  reach = 0;
  private reply: Message | null = null;

  /** `sees` tells whether the player has a place in view, `name` what somebody is called. */
  constructor(private top: HTMLElement, private low: HTMLElement, private sees: (at: Place) => boolean, private name: (player: number) => string) {
    new ResizeObserver(() => {
      this.reach = top.childElementCount ? top.offsetTop + top.offsetHeight : 0;
    }).observe(top);
  }

  show(text: string, kind: NoticeKind, about: About): void {
    this.list = this.list.filter((m) => !m.gone);
    const place = about.at && !this.sees(about.at) ? about.at : undefined;
    const same = this.list.find((m) => m.text === text);
    if (same) {
      same.say(place);
      return this.fit();
    }
    const m = new Message(text, kind, this.name, about);
    m.say(place);
    this.list.unshift(m);
    this.top.prepend(m.root);
    this.fit();
    m.root.style.setProperty('--tall', `${m.root.offsetHeight}px`);
    if (this.list.length <= MOST) return;
    // the oldest makes room, but one that calls the player stays as long as it can
    const old = this.list.slice(1).reverse().find((o) => !o.calls) ?? this.list[MOST];
    this.list.splice(this.list.indexOf(old), 1);
    old.leave();
  }

  /** They hang there as one block. */
  private fit(): void {
    for (const m of this.list) m.fit();
  }

  answer(text: string, kind: NoticeKind): void {
    if (this.reply && !this.reply.gone && this.reply.text === text) return this.reply.stay();
    this.reply = new Message(text, kind, this.name);
    this.reply.root.className = `reply ${kind}`;
    this.reply.stay();
    this.low.replaceChildren(this.reply.root);
  }

  /** Where to look next: something happened there and the player has not seen it. Trouble comes first, then what is newest. */
  get call(): Place | undefined {
    return this.next()?.unseen[0];
  }

  private next(): Message | undefined {
    const away = this.list.filter((m) => !m.gone && m.unseen.length);
    return away.find((m) => m.calls) ?? away[0];
  }

  /** Every frame. `go` takes the view to `call`, and stands on the message that is about that place. */
  update(go: Press): void {
    for (const m of this.list) {
      m.check();
      m.look(this.sees);
    }
    const next = this.next();
    let wider = false;
    for (const m of this.list) wider = m.cap(m === next ? go : undefined) || wider;
    if (wider) this.fit();
  }

  /** What is being told at the top of the screen: something `bad`, any other news, or nothing. */
  get told(): 'bad' | 'news' | null {
    const told = this.list.filter((m) => !m.gone);
    return told.some((m) => m.kind === 'bad') ? 'bad' : told.length ? 'news' : null;
  }

  clear(): void {
    this.list = [];
    this.top.replaceChildren();
    this.low.replaceChildren();
  }
}

/** What to do while an order waits for its target: a sign, its name and one line that goes on after a colon. */
export interface Prompt { id: string; face: Face; name: string; text: string }

/** A prompt is read this many times, in all matches together. After that the lit button and the mouse say enough. */
const READ = 4;

export class OrderPrompt {
  constructor(private lid: HTMLElement) {}

  /** `help` is false for players who turned the tips off. */
  show(p: Prompt | null, help: boolean): void {
    const told = !!p && help && timesRead(p.id) < READ;
    this.lid.classList.toggle('hidden', !told); // and keeps its words, because it takes a moment to go down
    if (!told) return;
    markRead(p.id);
    this.lid.innerHTML = withKeys(`<p><b>${p.name}:</b> ${p.text}</p><small>{Esc}cancel</small>`);
    this.lid.querySelector('p kbd')!.classList.add('next'); // the button of the mouse that has to be pressed now
    this.lid.prepend(drawFace(p.face));
  }
}

/** A tip: its picture, a heading if it has one, and the words. */
export function drawTip(face: Face, label: string | undefined, html: string): Node[] {
  const words = document.createElement('p');
  words.innerHTML = html;
  if (label) {
    const head = document.createElement('strong');
    head.textContent = label;
    words.prepend(head);
  }
  return [drawFace(face, 'tip'), words];
}
