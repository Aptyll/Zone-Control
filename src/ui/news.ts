import type { StructType, UnitType } from '../config';
import { TEAM_HUD as TEAM } from '../render/palette';
import { icon, type IconName } from './icons';
import { markRead, timesRead } from './learned';
import { text as setText } from './parts';
import { picture, structPicture, unitPicture, type PictureName } from './portraits';
import './news.css';

export type NoticeKind = 'info' | 'good' | 'warn' | 'bad' | 'big';

/** What a message is about, in its owner's color. It stands in front of the words, so most messages need no reading. */
export type Face = { picture: PictureName; color: string } | { icon: IconName; color: string } | { player: string };
export const aboutBuilding = (type: StructType, owner: number, elite = false): Face => ({ picture: structPicture(type, elite), color: TEAM[owner] });
export const aboutSoldier = (type: UnitType, owner: number): Face => ({ picture: unitPicture(type), color: TEAM[owner] });
export const aboutPlayer = (id: number): Face => ({ player: TEAM[id] });
export const sign = (name: IconName, color: string): Face => ({ icon: name, color });

export interface Place { x: number; y: number }

/** What else is known about a message. */
export interface About {
  /** Messages with the same key wait a while before they are told again. */
  key?: string;
  face?: Face;
  /** Where on the board it happened. */
  at?: Place;
}

/** Pictures are this wide, in HUD pixels. */
const FACE = 42;
/** Real seconds a message stays. Trouble in a place that the player has not looked at since is told for longer. */
const STAY = { normal: 3.4, big: 4.7, trouble: 6.5, fade: 0.5 };
/** More would hide the battlefield. */
const MOST = 3;

function drawFace(face: Face, size = FACE): Element {
  let e: HTMLElement;
  if ('picture' in face) e = picture(face.picture, face.color, size);
  else {
    e = document.createElement('span');
    if ('icon' in face) e.innerHTML = icon(face.icon);
    e.style.color = 'icon' in face ? face.color : face.player;
  }
  e.className = `notice-face${'player' in face ? ' player' : ''}`;
  return e;
}

/** One message on the screen. Saying it again keeps it there, counts it, and moves nothing. */
export class Message {
  readonly root = document.createElement('div');
  /** Where it happened, as long as the player has not looked there since: the newest first. */
  unseen: Place[] = [];
  private times = 0;
  private toldAt = 0;
  private count = document.createElement('b');
  private key = document.createElement('kbd');
  private timers: number[] = [];

  constructor(readonly text: string, readonly kind: NoticeKind, face?: Face) {
    this.root.className = `notice ${kind}`;
    if (face) this.root.append(drawFace(face));
    this.root.append(text, this.count, this.key);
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

  /** The player looked around: places they see now have done their job. */
  look(sees: (at: Place) => boolean): void {
    const called = this.calls;
    this.unseen = this.unseen.filter((p) => !sees(p));
    if (called && !this.calls) this.leaveIn(STAY.normal - (performance.now() - this.toldAt) / 1000);
  }

  /** Shows the key that takes the view there, or nothing. */
  cap(label: string): void {
    setText(this.key, label);
  }

  stay(): void {
    this.toldAt = performance.now();
    this.leaveIn(this.kind === 'big' ? STAY.big : this.calls ? STAY.trouble : STAY.normal);
  }

  private leaveIn(seconds: number): void {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.root.classList.remove('fade');
    this.timers = [
      window.setTimeout(() => this.root.classList.add('fade'), seconds * 1000),
      window.setTimeout(() => this.root.remove(), (seconds + STAY.fade) * 1000),
    ];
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

  /** `sees` tells whether the player has a place in view. */
  constructor(private top: HTMLElement, private low: HTMLElement, private sees: (at: Place) => boolean) {
    new ResizeObserver(() => {
      this.reach = top.childElementCount ? top.offsetTop + top.offsetHeight : 0;
    }).observe(top);
  }

  show(text: string, kind: NoticeKind, { face, at }: About): void {
    this.list = this.list.filter((m) => !m.gone);
    const place = at && !this.sees(at) ? at : undefined;
    const same = this.list.find((m) => m.text === text);
    if (same) return same.say(place);
    const m = new Message(text, kind, face);
    m.say(place);
    this.list.unshift(m);
    this.top.prepend(m.root);
    if (this.list.length <= MOST) return;
    // the oldest makes room, but one that calls the player stays as long as it can
    const old = this.list.slice(1).reverse().find((o) => !o.calls) ?? this.list[MOST];
    this.list.splice(this.list.indexOf(old), 1);
    old.root.remove();
  }

  answer(text: string, kind: NoticeKind): void {
    if (this.reply && !this.reply.gone && this.reply.text === text) return this.reply.stay();
    this.reply = new Message(text, kind);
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

  /** Every frame. `key` goes to `call`, and stands on the message that is about that place. */
  update(key: string): void {
    for (const m of this.list) m.look(this.sees);
    const next = this.next();
    for (const m of this.list) m.cap(m === next ? key : '');
  }

  clear(): void {
    this.list = [];
    this.top.replaceChildren();
    this.low.replaceChildren();
  }
}

/** What to do while an order waits for its target: a sign, its name and one line. */
export interface Prompt { id: string; face: Face; name: string; text: string }

/** A prompt is read this many times, in all matches together. After that the lit button and the mouse say enough. */
const READ = 4;

export class OrderPrompt {
  private words = document.createElement('div');
  private why = document.createElement('strong');

  constructor(private root: HTMLElement) {
    root.append(this.words, this.why);
  }

  /** `help` is false for players who turned the tips off. */
  show(p: Prompt | null, help: boolean): void {
    this.words.replaceChildren();
    if (p && help && timesRead(p.id) < READ) {
      markRead(p.id);
      this.words.innerHTML = `<b>${p.name}</b><span>${p.text}</span><small><kbd>Esc</kbd> cancels</small>`;
      this.words.prepend(drawFace(p.face, 34));
    }
    this.warn('');
  }

  /** Why the spot under the mouse is a bad one. Everybody gets to see this. */
  warn(why: string): void {
    setText(this.why, why);
    this.root.classList.toggle('hidden', !this.words.childNodes.length && !why);
  }
}
