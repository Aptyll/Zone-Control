import { CHAT } from '../config';
import type { ChatTarget } from '../match/chat';
import './chat.css';

export interface ChatHost {
  /** The person in this seat, or null for a computer. */
  name(seat: number): string | null;
  color(seat: number): string;
  me(): number;
  allied(seat: number): boolean;
  send(to: ChatTarget, text: string): void;
  /** Tells the server about somebody. Missing where nobody would hear it, such as a match among friends. */
  report?: (seat: number) => void;
}

/** Shown to the player, never as HTML: this is where other people's words end up on screen. */
interface Line {
  el: HTMLElement;
  from: number;
}

/**
 * Typed chat during an online match. Enter writes to the partner, Shift+Enter to everyone, as in StarCraft II.
 * Closed, new messages show for a few seconds and never catch a click meant for the battlefield. Open, a click on a
 * name offers Mute and Report.
 */
export class ChatBox {
  private readonly root = document.createElement('div');
  private readonly back = document.createElement('div');
  private readonly log = document.createElement('div');
  private readonly form = document.createElement('form');
  private readonly field = document.createElement('input');
  private readonly target = document.createElement('button');
  private lines: Line[] = [];
  private readonly muted = new Set<number>();
  private readonly reported = new Set<number>();
  private to: ChatTarget = 'team';
  private host: ChatHost | null = null;

  constructor(parent: HTMLElement) {
    this.root.id = 'chat';
    this.log.className = 'chat-log';
    this.log.setAttribute('role', 'log');
    this.field.maxLength = CHAT.maxLength;
    this.field.autocomplete = 'off';
    this.field.setAttribute('aria-label', 'Message');
    this.target.type = 'button';
    this.target.className = 'slab words chat-to';
    const write = document.createElement('label');
    write.className = 'slab chat-write';
    write.append(this.field);
    this.form.append(this.target, write);
    this.back.append(this.log);
    this.root.append(this.back, this.form);
    this.root.hidden = true;
    parent.append(this.root);

    this.target.addEventListener('click', () => this.aim(this.to === 'team' ? 'all' : 'team'));
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.field.value.trim();
      if (text) this.host?.send(this.to, text);
      this.close();
    });
    this.field.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      else if (e.key === 'Tab') {
        e.preventDefault();
        this.aim(this.to === 'team' ? 'all' : 'team');
      }
    });
    // before the browser gives Enter to whatever button was clicked last
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !this.host || this.isOpen || e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.target instanceof HTMLInputElement || document.querySelector('#menu:not([hidden]), #match-menu:not([hidden]), #overlay:not(.hidden)')) return;
      e.preventDefault();
      e.stopPropagation();
      this.open(e.shiftKey ? 'all' : 'team');
    }, true);
    window.addEventListener('pointerdown', (e) => {
      if (this.isOpen && !this.root.contains(e.target as Node)) this.close();
    }, true);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  /** True when the player no longer wants to hear from this seat. */
  mutes(seat: number): boolean {
    return this.muted.has(seat);
  }

  /** A match begins (`host`) or is put away (null). */
  start(host: ChatHost | null): void {
    this.host = host;
    this.close();
    this.lines = [];
    this.log.replaceChildren();
    this.muted.clear();
    this.reported.clear();
    this.root.hidden = !host;
  }

  /** True when there is a person to talk to. */
  private get partner(): boolean {
    const h = this.host!;
    for (let i = 0; i < 8; i++) if (i !== h.me() && h.allied(i) && h.name(i) !== null) return true;
    return false;
  }

  private aim(to: ChatTarget): void {
    this.to = to === 'team' && !this.partner ? 'all' : to;
    this.target.textContent = this.to === 'team' ? 'Partner' : 'Everyone';
    this.target.dataset.tip = 'Who reads this. Tab switches';
    this.root.dataset.to = this.to;
    this.field.placeholder = this.to === 'team' ? 'Only your partner reads this' : 'Everyone in the match reads this';
    this.field.focus();
  }

  open(to: ChatTarget): void {
    if (!this.host) return;
    this.root.classList.add('open');
    this.back.className = 'slab chat-log-slab';
    this.aim(to);
    this.log.scrollTop = this.log.scrollHeight;
  }

  close(): void {
    this.root.classList.remove('open');
    this.back.className = '';
    this.field.value = '';
    this.field.blur();
    this.log.querySelector('.chat-acts')?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  receive(from: number, to: ChatTarget, text: string): void {
    const h = this.host;
    if (!h || this.muted.has(from)) return;
    const el = document.createElement('div');
    el.className = 'chat-line';
    if (to === 'all') el.append(part('span', 'chat-all', 'All'));
    // a span, because a button cannot flow with the text after it
    const name = part('span', 'chat-name', from === h.me() ? 'You' : h.name(from) ?? `Player ${from + 1}`);
    name.style.color = h.color(from);
    if (from !== h.me()) {
      name.dataset.tip = 'Mute or report';
      name.setAttribute('role', 'button');
      name.addEventListener('click', () => this.offer(el, from));
    }
    el.append(name, part('span', 'chat-text', text));
    this.add(el, from);
  }

  /** A line from the game itself. */
  note(text: string): void {
    this.add(part('div', 'chat-line note', text), -1);
  }

  private add(el: HTMLElement, from: number): void {
    this.lines.push({ el, from });
    if (this.lines.length > CHAT.history) this.lines.shift()!.el.remove();
    this.log.append(el);
    this.log.scrollTop = this.log.scrollHeight;
    setTimeout(() => el.classList.add('old'), CHAT.showFor * 1000);
  }

  private offer(line: HTMLElement, seat: number): void {
    const had = line.nextElementSibling?.classList.contains('chat-acts');
    this.log.querySelector('.chat-acts')?.remove();
    if (had) return;
    const acts = document.createElement('div');
    acts.className = 'chat-acts';
    const button = (label: string, tip: string, run: () => void) => {
      const b = part('button', 'slab words', label) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.tip = tip;
      b.addEventListener('click', () => {
        acts.remove();
        run();
        this.field.focus();
      });
      acts.append(b);
    };
    const name = this.host!.name(seat) ?? 'this player';
    if (this.muted.has(seat)) button('Unmute', 'Show their messages again', () => this.muted.delete(seat));
    else button('Mute', 'Hide their messages for this match. They are not told', () => this.mute(seat));
    if (this.host!.report && !this.reported.has(seat)) {
      button('Report', 'Mutes them, and tells the server. Reports in several matches switch their chat off for a while', () => {
        this.mute(seat);
        this.reported.add(seat);
        this.host!.report!(seat);
        this.note(`You reported ${name}`);
      });
    }
    line.after(acts);
    acts.scrollIntoView({ block: 'nearest' });
  }

  private mute(seat: number): void {
    this.muted.add(seat);
    for (const l of this.lines) if (l.from === seat) l.el.classList.add('muted');
    this.note(`${this.host!.name(seat) ?? 'Player'} is muted for this match`);
  }
}

function part(tag: string, className: string, text: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}
