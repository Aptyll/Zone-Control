import type { StructType, UnitType } from '../config';
import { TEAM } from '../render/palette';
import { saveValue, savedValue } from '../settings/store';
import { icon, type IconName } from './icons';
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

/** What else is known about a message. */
export interface About {
  /** Messages with the same key wait a while before they are told again. */
  key?: string;
  face?: Face;
  /** Where on the board it happened. */
  at?: { x: number; y: number };
}

/** Pictures are this wide, in HUD pixels. */
const FACE = 42;
/** Real seconds a message stays. */
const STAY = { normal: 3.4, big: 4.7, fade: 0.5 };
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
  at: About['at'];
  private times = 1;
  private count = document.createElement('b');
  private key = document.createElement('kbd');
  private timers: number[] = [];

  constructor(readonly text: string, readonly kind: NoticeKind, { face, at }: About = {}) {
    this.at = at;
    this.root.className = `notice ${kind}`;
    if (face) this.root.append(drawFace(face));
    this.root.append(text, this.count, this.key);
    this.stay();
  }

  again(at: About['at']): void {
    this.at = at ?? this.at;
    this.count.textContent = `×${++this.times}`;
    this.stay();
  }

  /** Shows the key that takes the view there, or nothing. */
  cap(label: string): void {
    setText(this.key, label);
  }

  stay(): void {
    this.timers.forEach((t) => window.clearTimeout(t));
    this.root.classList.remove('fade');
    const seconds = this.kind === 'big' ? STAY.big : STAY.normal;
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
  list: Message[] = [];
  private reply: Message | null = null;

  constructor(private top: HTMLElement, private low: HTMLElement) {}

  show(text: string, kind: NoticeKind, about: About): void {
    this.list = this.list.filter((m) => !m.gone);
    const same = this.list.find((m) => m.text === text);
    if (same) return same.again(about.at);
    const m = new Message(text, kind, about);
    this.list.unshift(m);
    this.top.prepend(m.root);
    for (const old of this.list.splice(MOST)) old.root.remove();
  }

  answer(text: string, kind: NoticeKind): void {
    if (this.reply && !this.reply.gone && this.reply.text === text) return this.reply.stay();
    this.reply = new Message(text, kind);
    this.low.replaceChildren(this.reply.root);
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
const SAVED = 'promptsRead';

export class OrderPrompt {
  private words = document.createElement('div');
  private why = document.createElement('strong');

  constructor(private root: HTMLElement) {
    root.append(this.words, this.why);
  }

  /** `help` is false for players who turned the tips off. */
  show(p: Prompt | null, help: boolean): void {
    const read = { ...(savedValue(SAVED) as Record<string, number> | undefined) };
    this.words.replaceChildren();
    if (p && help && (read[p.id] ?? 0) < READ) {
      saveValue(SAVED, { ...read, [p.id]: (read[p.id] ?? 0) + 1 });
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

  /** Explains every order again. */
  static forget(): void {
    saveValue(SAVED, undefined);
  }
}
