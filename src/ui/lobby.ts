import { TEAM, playerLook } from '../render/palette';
import { AI, FAIR_PLAY, MODES, type Difficulty, type Mode } from '../config';
import { computerFace, myLook, onCollectionChange, pictureEl, pictureIn, playerFace } from '../collection';
import type { Game } from '../game';
import { MAX_NAME, cleanCode, cleanLook, cleanName, type LobbyPlayer, type LobbyState } from '../net/protocol';
import { MATCH_SERVER, OnlineSession, inviteLink, invitedTo, version, type OnlineMatch, type Problem } from '../net/session';
import { nickname, playerName, rename, typedName } from '../profile/profile';
import { ChatBox } from './chat';
import type { Hud } from './hud';
import { aboutPlayer } from './news';
import { cutCorners } from './parts';
import { QuickPlay } from './quick';

const MODE_TEXT: Record<Mode, { name: string; note: string }> = {
  teams: { name: 'Teams', note: 'Four pairs' },
  ffa: { name: 'Free for all', note: 'Four players, no partners' },
};
const LEVEL_TEXT: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** What went wrong, in one sentence, and the button that helps. */
const PROBLEMS: Record<Problem, { title: string; text: string; button: string }> = {
  missing: { title: 'Match not found', text: 'There is no match with this code. It may have ended.', button: 'Type another code' },
  started: { title: 'Already running', text: 'This match has started without you. Ask your friend to let you into the next one.', button: 'Try again' },
  full: { title: 'Match is full', text: 'Every seat in this match is taken by a person.', button: 'Try again' },
  taken: { title: 'Open in another tab', text: 'You opened this match in another tab, so this one has stopped.', button: 'Play in this tab' },
  version: { title: 'New version', text: 'The game was updated. Refresh the page to play this match. If that does not help, try again in a few minutes.', button: 'Refresh' },
  updated: { title: 'The game was updated', text: 'This match runs on the version from before the update, so you cannot get back in. Sorry about that.', button: 'New match' },
  unreachable: { title: 'No connection', text: 'We cannot reach the match server. Check your internet and try again.', button: 'Try again' },
};

/** In CSS pixels. */
const SEAT_PICTURE = 46;

/** Where this browser remembers that its match came from the queue, for somebody who refreshes or closes the tab in the middle of it. */
const QUICK_KEY = 'zc-quick';
/** The version this tab has already refreshed itself to get away from. */
const REFRESHED_KEY = 'zc-refreshed';

/** Playing with people: the screens before and after an online match, and the messages during one. */
export class Lobby {
  private session: OnlineSession | null = null;
  /** The last screen drawn, so that nothing is redrawn under the mouse without a reason. */
  private shown = '';
  /** A running match this person walked away from: they can still go back. */
  private leftCode = '';
  private readonly banner = document.createElement('div');
  /** Which seats a computer player held at the last look, or null when we have to look first. */
  private covered: boolean[] | null = null;
  /** Who the seats belonged to at the last look. */
  private people: Array<string | null> = [];
  /** Which partner commanded each seat at the last look. */
  private commanders: number[] = [];
  /** This match came from the queue: strangers, no lobby, and reports are heard. */
  private quick = false;
  /** The server passes on nothing this person writes. */
  private quiet = false;
  /** Seed of the match the chat belongs to: getting back into it keeps what was said. */
  private chatting: number | null = null;
  /** Said "not my partner again" after this match. */
  private avoiding = false;
  private reportedPartner = false;
  private readonly chat: ChatBox;
  private readonly finder: QuickPlay;

  constructor(private readonly game: Game, private readonly hud: Hud, root: HTMLElement) {
    this.banner.id = 'netbar';
    this.banner.className = 'slab';
    cutCorners(this.banner, 'br bl');
    this.banner.hidden = true;
    root.append(this.banner);
    this.chat = new ChatBox(root);
    this.finder = new QuickPlay(game, hud, (code, token) => this.enter(code, undefined, token), () => this.hud.showStart());
    onCollectionChange(() => this.session?.wear(myLook()));
  }

  // ------------------------------------------------------------------ start screen

  /** The buttons on the start screen, or nothing when this build has no match server. */
  entry(): string {
    if (!MATCH_SERVER) return '';
    return this.leftCode
      ? '<button id="friends-btn" class="ghost-btn">Back to your match</button>'
      : '<button id="quick-btn" class="ghost-btn" data-tip="Play with and against real people. Starts within 20 seconds">Quick match</button><button id="friends-btn" class="ghost-btn" data-tip="Send friends a link to a match of your own">Play with friends</button>';
  }

  bindEntry(): void {
    document.getElementById('quick-btn')?.addEventListener('click', () => {
      this.game.audio?.click();
      this.finder.start();
    });
    document.getElementById('friends-btn')?.addEventListener('click', () => {
      this.game.audio?.click();
      if (this.leftCode) this.enter(this.leftCode);
      else this.showFriends();
    });
  }

  /** Follows an invite link in the address. False when there is none. */
  openInvite(): boolean {
    const code = invitedTo();
    if (!MATCH_SERVER || !code) return false;
    if (remembered(`zc-match-${code}`)) this.enter(code); // this browser already has a seat there, maybe from a tab that was closed
    else this.showJoin(code);
    return true;
  }

  private showFriends(problem = ''): void {
    const o = this.screen(`
      <form class="screen-card online">
        <h2>Play with friends</h2>
        ${nameField()}
        <button class="big-btn" value="create">Create match</button>
        <p class="small muted">You get a link to send to your friends.</p>
        <div class="or"><span>or</span></div>
        <label class="field"><span>Got a code from a friend?</span>
          <span class="field-row"><input id="code-field" class="text-field code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="6 letters">
          <button class="ghost-btn" value="join">Join</button></span></label>
        <p class="form-error" role="alert">${problem}</p>
        <button type="button" id="online-back" class="ghost-btn">Back</button>
      </form>`);
    const codeField = o.querySelector<HTMLInputElement>('#code-field')!;
    this.bindForm(o, (button) => {
      const typed = codeField.value;
      // Enter presses the first button, so somebody who typed a code would create a match by accident
      const join = button === 'join' || (document.activeElement === codeField && typed.trim() !== '');
      if (!join) {
        this.enter(null, { mode: this.hud.mode, difficulty: this.hud.difficulty });
        return '';
      }
      const code = cleanCode(/[?&]match=(\w+)/.exec(typed)?.[1] ?? typed); // a pasted link works too
      if (!code) {
        codeField.focus();
        return 'A match code has 6 letters, like QWERTY.';
      }
      this.enter(code);
      return '';
    });
  }

  private showJoin(code: string): void {
    const o = this.screen(`
      <form class="screen-card online">
        <h2>You are invited to a match</h2>
        <p class="tag">Match <b class="code">${code}</b></p>
        ${nameField()}
        <button class="big-btn">Join</button>
        <p class="small muted">Never played before? Short tips in the match show you how.</p>
        <p class="form-error" role="alert"></p>
        <button type="button" id="online-back" class="ghost-btn">Back to the start screen</button>
      </form>`);
    this.bindForm(o, () => {
      this.enter(code);
      return '';
    });
  }

  /** `go` gets the value of the pressed button and returns what is wrong, or ''. */
  private bindForm(o: HTMLElement, go: (button: string) => string): void {
    const name = o.querySelector<HTMLInputElement>('#name-field')!;
    const error = o.querySelector<HTMLElement>('.form-error')!;
    o.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const clean = cleanName(name.value);
      if (!clean) {
        error.textContent = 'Type a name first, so your friends know who you are.';
        name.focus();
        return;
      }
      rename(clean);
      this.game.audio?.click();
      error.textContent = go(((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? '');
    });
    document.getElementById('online-back')!.addEventListener('click', () => this.leave());
    if (!name.value) name.focus();
  }

  // ------------------------------------------------------------------ in a room

  /** `ticket`: what the queue gave us to get in. */
  private enter(code: string | null, create?: { mode: Mode; difficulty: Difficulty }, ticket?: string): void {
    this.drop();
    this.leftCode = '';
    if (ticket) for (const store of STORES) stored(() => store().setItem(QUICK_KEY, code!));
    this.quick = code !== null && remembered(QUICK_KEY) === code;
    this.quiet = this.avoiding = this.reportedPartner = false;
    this.chatting = null;
    const s = new OnlineSession(this.quick ? nickname() : playerName(), myLook(), code, create, ticket);
    s.onChat = (from, to, text) => {
      if (this.session === s) this.chat.receive(from, to, text);
    };
    s.onQuiet = () => {
      this.quiet = true;
    };
    s.loaded = () => this.game.view.ready || this.game.skipWait;
    this.session = s;
    s.onChange = () => {
      if (this.session === s) this.changed(s);
    };
    s.onMatch = (match) => {
      if (this.session === s) this.play(match);
    };
    this.changed(s);
  }

  /** Forgets the session without telling the server. */
  private drop(): void {
    const s = this.session;
    this.session = null;
    this.banner.hidden = true;
    this.chat.start(null);
    this.chatting = null;
    if (s && s.link !== 'closed') s.leave();
  }

  private changed(s: OnlineSession): void {
    if (s.link === 'closed') {
      this.session = null;
      this.banner.hidden = true;
      this.chat.start(null);
      this.game.endOnline();
      // after an update the lobby waits for the new version: get it without asking, but not twice in vain
      if (s.problem === 'version' && !s.match && stored(() => sessionStorage.getItem(REFRESHED_KEY)) !== version) {
        stored(() => sessionStorage.setItem(REFRESHED_KEY, version));
        return refresh(s.code);
      }
      if (s.problem) this.showProblem(s.problem, s.code);
      return;
    }
    if (s.match) return this.game.dress(); // `update` watches over the match, but somebody may have come in or put on something else
    this.game.endOnline(); // it may still be there when it ended without us
    this.banner.hidden = true;
    if (s.lobby && location.href !== inviteLink(s.code)) history.replaceState(null, '', inviteLink(s.code)); // a refresh comes back here
    if (this.quick && s.lobby?.phase === 'over') return this.again(s.code); // refreshed after the end
    if (!s.lobby || this.quick) {
      const html = `<div class="screen-card online"><h2>${s.link === 'lost' ? 'Still trying to connect...' : this.quick ? 'Match found' : 'Connecting...'}</h2>
        ${this.quick ? '<p class="tag">Getting everyone in...</p>' : ''}
        <button id="online-back" class="ghost-btn">${this.quick ? 'Leave' : 'Cancel'}</button></div>`;
      if (html === this.shown && this.hud.overlayHas('.online')) return;
      const o = this.screen(html);
      o.querySelector('#online-back')!.addEventListener('click', () => this.leave());
      return;
    }
    if (s.lobby.phase === 'over') s.again(); // everybody has seen the end, so the room can take the next match
    else this.showLobby(s, s.lobby);
  }

  private showLobby(s: OnlineSession, l: LobbyState): void {
    const { teamSize } = MODES[l.mode];
    const { colors } = playerLook(l.mode);
    const me = l.players.find((p) => p.id === s.you);
    const host = cleanName(l.players.find((p) => p.id === l.host)?.name);
    const waiting = l.phase === 'lobby' && s.link === 'open';
    this.hud.tint(colors[me?.seat ?? 0]);
    const seat = (i: number): string => {
      const p = l.players.find((q) => q.seat === i);
      const color = `style="--c:${colors[i]}"`;
      if (p) return takenSeat(p, l, s.you, color);
      return waiting
        ? `<button class="seat free" data-seat="${i}" ${color}><i data-face></i><span class="who"><span class="ai">AI</span><span class="sit">Sit here</span></span></button>`
        : `<div class="seat" ${color}><i data-face></i><span class="who"><span class="ai">AI</span></span></div>`;
    };
    const teams = Array.from({ length: colors.length / teamSize }, (_, t) => {
      const seats = Array.from({ length: teamSize }, (_, k) => t * teamSize + k);
      const own = me !== undefined && seats.includes(me.seat);
      return `<div class="seat-team${own ? ' own' : ''}">${teamSize > 1 ? `<h4>${own ? 'Your team' : `Team ${t + 1}`}</h4>` : ''}${seats.map(seat).join('')}</div>`;
    }).join('');
    const modes = (Object.keys(MODES) as Mode[]).map((m) => {
      const tooMany = l.players.length > MODES[m].colors.length;
      return `<button data-m="${m}" class="${m === l.mode ? 'sel' : ''}"${tooMany ? ' disabled' : ''}>${MODE_TEXT[m].name}<small>${tooMany ? `Only ${MODES[m].colors.length} seats` : MODE_TEXT[m].note}</small></button>`;
    }).join('');
    const levels = (Object.keys(AI) as Difficulty[]).map((d) => `<button data-d="${d}" class="${d === l.difficulty ? 'sel' : ''}">${LEVEL_TEXT[d]}</button>`).join('');
    const people = l.players.length;
    const fill = people < colors.length ? 'AI plays every empty seat' : 'Every seat is taken';
    const ready = people < 2 ? `Send the link to a friend. ${fill}, so 2 people are enough to start.` : `${people} people are here. ${fill}, so you can start right away.`;
    const status = s.link !== 'open' ? 'Connection lost. Trying to get back in...' : l.phase === 'match' ? 'One moment, the match is still running...' : '';
    const html = `
      <div class="screen-card online lobby">
        <h2>Match <span class="code">${l.code}</span></h2>
        <label class="invite"><span>Send this link to your friends</span>
          <span class="field-row"><input id="link-field" class="text-field" readonly value="${inviteLink(l.code)}"><button id="copy-btn" class="ghost-btn">Copy link</button></span></label>
        <h3>Seats</h3>
        <div class="seats">${teams}</div>
        ${people < colors.length ? '<p class="small muted">Click a free seat to move there.</p>' : ''}
        ${s.hosting
          ? `<div class="settings"><div><h3>Mode</h3><div class="diff">${modes}</div></div><div><h3>AI difficulty</h3><div class="diff">${levels}</div></div></div>`
          : `<p class="settings-text">${MODE_TEXT[l.mode].name}, ${LEVEL_TEXT[l.difficulty].toLowerCase()} AI</p>`}
        <p class="lobby-status${s.link === 'open' ? '' : ' lost'}">${status || (s.hosting ? ready : `Waiting for ${host || 'the host'} to start. ${fill}.`)}</p>
        <div class="screen-actions">
          ${s.hosting ? `<button id="online-start" class="big-btn"${waiting ? '' : ' disabled'}>Start match</button>` : ''}
          <button id="online-back" class="ghost-btn">Leave</button>
        </div>
      </div>`;
    if (html === this.shown && this.hud.overlayHas('.lobby')) return;
    const focused = focusKey(document.activeElement);
    const o = this.screen(html);
    o.querySelectorAll<HTMLElement>('[data-face]').forEach((e, i) => e.replaceWith(e.dataset.face ? pictureEl(e.dataset.face, SEAT_PICTURE) : computerFace(colors[i], SEAT_PICTURE)));
    const link = o.querySelector<HTMLInputElement>('#link-field')!;
    link.addEventListener('click', () => link.select());
    const copyButton = o.querySelector<HTMLButtonElement>('#copy-btn')!;
    copyButton.addEventListener('click', () => void copyLink(link, copyButton));
    o.querySelectorAll<HTMLElement>('[data-seat]').forEach((b) => b.addEventListener('click', () => this.pressed(() => s.sit(Number(b.dataset.seat)))));
    o.querySelectorAll<HTMLElement>('[data-m]').forEach((b) => b.addEventListener('click', () => this.pressed(() => s.set({ mode: b.dataset.m as Mode }))));
    o.querySelectorAll<HTMLElement>('[data-d]').forEach((b) => b.addEventListener('click', () => this.pressed(() => s.set({ difficulty: b.dataset.d as Difficulty }))));
    o.querySelector('#online-start')?.addEventListener('click', () => this.pressed(() => s.start()));
    o.querySelector('#online-back')!.addEventListener('click', () => this.leave());
    if (focused) o.querySelector<HTMLElement>(focused)?.focus();
  }

  private pressed(run: () => void): void {
    this.game.audio?.click();
    run();
  }

  private showProblem(why: Problem, code: string): void {
    const lostMatch = this.quick && (why === 'missing' || why === 'started');
    const p = lostMatch ? { title: 'This match is over', text: 'It ended, or your seat went to somebody else.', button: 'Find another match' } : PROBLEMS[why];
    const o = this.screen(`
      <div class="screen-card online">
        <h2>${p.title}</h2>
        <p class="tag">${p.text}</p>
        <div class="screen-actions"><button id="problem-btn" class="big-btn">${p.button}</button><button id="online-back" class="ghost-btn">Back to the start screen</button></div>
      </div>`);
    o.querySelector('#problem-btn')!.addEventListener('click', () => {
      this.game.audio?.click();
      if (lostMatch || (this.quick && why === 'updated')) this.again(code);
      else if (why === 'missing' || why === 'updated') {
        clearAddress();
        this.showFriends();
      } else if (why === 'version') refresh(code);
      else this.enter(code);
    });
    o.querySelector('#online-back')!.addEventListener('click', () => this.leave());
  }

  /** Out of this quick match and into the next one. */
  private again(code: string): void {
    this.drop();
    clearAddress();
    this.game.endOnline();
    this.finder.start(code);
  }

  /** Out of the room and back to the main menu. */
  leave(): void {
    this.game.audio?.click();
    const s = this.session;
    this.leftCode = s?.match && s.lobby?.phase === 'match' && s.match.sim.world.winner < 0 ? s.code : '';
    this.drop();
    clearAddress();
    this.game.endOnline();
    this.hud.showStart();
  }

  private screen(html: string): HTMLElement {
    this.shown = html;
    return this.hud.screen(html);
  }

  // ------------------------------------------------------------------ during a match

  private play(match: OnlineMatch): void {
    this.covered = null;
    this.hud.hideOverlay();
    match.quick = this.quick;
    this.game.startOnline(match);
    this.openChat(match);
    this.update();
  }

  private openChat(match: OnlineMatch): void {
    if (this.chatting === match.setup.seed) return;
    this.chatting = match.setup.seed;
    const quietNote = 'Several players reported you, so nobody can read your messages for a few matches.';
    this.chat.start({
      name: (i) => this.personName(i),
      color: (i) => TEAM[i],
      me: () => match.seat,
      allied: (i) => this.game.world.allied(i, match.seat),
      send: (to, text) => {
        if (text === '-c') this.game.toggleSharing(); // what the original's players type for it
        else if (this.quiet) this.chat.note(quietNote);
        else this.session?.say(to, text);
      },
      report: this.quick ? (i) => this.finder.queue.report(this.session?.code ?? '', i) : undefined,
    });
    if (this.quiet) this.chat.note(quietNote);
    else if (match.sim.names.some((n, i) => n !== null && i !== match.seat)) this.chat.note('Press Enter to write to your partner, Shift+Enter to everyone.');
  }

  /** True when the player muted the person in this seat. */
  mutes(seat: number): boolean {
    return this.chat.mutes(seat);
  }

  /** Ten times a second while a match is on screen. */
  update(): void {
    const m = this.game.online;
    const s = this.session;
    if (!m || !s) return;
    const progress = m.catchingUp;
    const over = m.sim.world.winner >= 0;
    const text = s.link === 'lost' && !over ? 'Connection lost. Trying to get back in...'
      : m.horizon === 0 ? 'Waiting for everyone to load'
        : progress !== null ? `Catching up ${Math.floor(100 * Math.min(1, progress))}%`
          : m.covered && !over ? 'Taking your seat back...'
            : s.idle > FAIR_PLAY.idleWarn && !over && !this.game.fallen ? 'Still there? Move the mouse, or someone else takes over your army' : '';
    this.banner.hidden = !text;
    if (this.banner.textContent !== text) this.banner.textContent = text;
    this.banner.classList.toggle('lost', s.link === 'lost' || (s.idle > FAIR_PLAY.idleWarn && !!text));
    this.banner.style.setProperty('--done', `${progress === null ? 0 : 100 * Math.min(1, progress)}%`);

    if (progress !== null || m.horizon === 0) return;
    const now = m.sim.names.map((_, i) => m.sim.isAI(i));
    const { players } = m.sim.world;
    if (this.covered && !over) {
      m.sim.names.forEach((name, i) => {
        if (name === null || i === m.seat || !players[i].alive) return;
        const by = players[i].commander;
        const face = aboutPlayer(this.game, i);
        // my own partner: the game itself says so
        if (by !== this.commanders[i] && !now[i] && !this.covered![i] && players[i].team !== players[m.seat].team) {
          return this.hud.notice(by === i ? `${this.nameOf(m, i)} is back` : `${this.nameOf(m, i)} left. ${this.nameOf(m, by)} commands both armies`, 'info', { face });
        }
        if (now[i] === this.covered![i]) return;
        if (this.people[i] === null) return this.hud.notice(`${this.nameOf(m, i)} joined and takes over from the AI`, 'good', { face });
        this.hud.notice(now[i] ? `${this.nameOf(m, i)} dropped out. AI is covering` : `${this.nameOf(m, i)} is back`, now[i] ? 'warn' : 'good', { face });
      });
    }
    this.covered = now;
    this.people = [...m.sim.names];
    this.commanders = players.map((p) => p.commander);
  }

  /** The person in this seat, or null for a computer player. */
  personName(seat: number): string | null {
    const m = this.game.online;
    return m && m.sim.names[seat] !== null ? this.nameOf(m, seat) : null;
  }

  private nameOf(m: OnlineMatch, seat: number): string {
    return cleanName(m.sim.names[seat]) || `Player ${seat + 1}`;
  }

  /** What happens to the match when this player leaves it. */
  leaveNote(): string {
    return `${this.hasPartner() ? 'Your partner takes over your army.' : 'An AI takes over your army.'} ${this.quick ? 'You can come back from the main menu.' : 'The match link lets you come back.'}`;
  }

  /** The seat of the person this player teamed up with, or -1. */
  private partnerSeat(): number {
    const m = this.game.online;
    if (!m) return -1;
    return m.sim.names.findIndex((n, i) => n !== null && i !== m.seat && m.sim.world.allied(i, m.seat));
  }

  private hasPartner(): boolean {
    const i = this.partnerSeat();
    return i >= 0 && !this.game.online!.sim.isAI(i) && this.game.world.players[i].commander === i;
  }

  /** The buttons under the results of an online match. While others still play, there is no lobby to go back to. */
  endButtons(over: boolean): string {
    if (this.quick) {
      return over
        ? '<button id="next-btn" class="big-btn">Play again</button><button id="menu-btn" class="ghost-btn">Leave</button>'
        : '<button id="watch-btn" class="big-btn">Keep watching</button><button id="next-btn" class="ghost-btn">Find another match</button><button id="menu-btn" class="ghost-btn">Leave</button>';
    }
    return over
      ? '<button id="again-btn" class="big-btn">Back to the lobby</button><button id="menu-btn" class="ghost-btn">Leave</button>'
      : '<button id="watch-btn" class="big-btn">Keep watching</button><button id="menu-btn" class="ghost-btn">Leave match</button>';
  }

  bindEnd(): void {
    if (this.quick) this.rateRow();
    document.getElementById('next-btn')?.addEventListener('click', () => {
      this.game.audio?.click();
      this.again(this.session?.code ?? '');
    });
    document.getElementById('again-btn')?.addEventListener('click', () => {
      const s = this.session;
      if (!s?.lobby) return this.leave();
      this.game.audio?.click();
      this.game.endOnline();
      s.again();
      this.banner.hidden = true;
      this.showLobby(s, s.lobby);
    });
    document.getElementById('menu-btn')!.addEventListener('click', () => this.leave());
    document.getElementById('watch-btn')?.addEventListener('click', () => this.hud.hideOverlay());
  }

  /** Under the results of a quick match: what this player thinks of the partner. Only the server hears it. */
  private rateRow(): void {
    const { queue } = this.finder;
    if (this.game.world.winner >= 0) queue.collectCard();
    const seat = this.partnerSeat();
    const code = this.session?.code;
    if (seat < 0 || !code) return;
    const row = document.createElement('div');
    row.className = 'partner-row';
    row.innerHTML = `<span>Your partner was <b>${this.personName(seat)}</b></span>
      <button data-tip="You can still meet as opponents. They are not told">Not my partner again</button>
      <button data-tip="For insults or ruining the match on purpose. Reports in several matches switch their chat off">Report</button>`;
    row.style.setProperty('--edge', TEAM[seat]);
    row.prepend(playerFace(this.game, seat, 32));
    const [avoid, report] = row.querySelectorAll('button');
    const draw = () => {
      avoid.classList.toggle('on', this.avoiding);
      avoid.setAttribute('aria-pressed', String(this.avoiding));
      report.disabled = this.reportedPartner;
      report.textContent = this.reportedPartner ? 'Reported' : 'Report';
    };
    draw();
    avoid.addEventListener('click', () => {
      this.avoiding = !this.avoiding;
      queue.avoid(code, seat, this.avoiding);
      draw();
    });
    report.addEventListener('click', () => {
      this.reportedPartner = true;
      queue.report(code, seat);
      draw();
    });
    document.querySelector('.end-card .screen-actions')!.before(row);
  }
}

// ------------------------------------------------------------------ small parts

function takenSeat(p: LobbyPlayer, l: LobbyState, you: number, color: string): string {
  const tags = [p.id === you ? 'You' : '', p.id === l.host ? 'Host' : '', p.online ? '' : 'Offline'].filter(Boolean).join(', ');
  return `<div class="seat taken${p.id === you ? ' me' : ''}${p.online ? '' : ' away'}" ${color}><i data-face="${pictureIn(cleanLook(p.look))}"></i><span class="who"><b>${cleanName(p.name)}</b>${tags ? `<small>${tags}</small>` : ''}</span></div>`;
}

const nameField = (): string =>
  `<label class="field"><span>Your name</span><input id="name-field" class="text-field" maxlength="${MAX_NAME}" autocomplete="nickname" spellcheck="false" placeholder="What friends call you" value="${typedName()}"></label>`;

/** Takes the match out of the address, so that a refresh does not go back there. */
function clearAddress(): void {
  const url = new URL(location.href);
  if (!url.searchParams.has('match')) return;
  url.searchParams.delete('match');
  history.replaceState(null, '', url);
}

/** Finds the same button again after a redraw, for people who use the keyboard. */
function focusKey(e: Element | null): string {
  if (!(e instanceof HTMLElement) || !e.closest('.lobby')) return '';
  const [key, value] = Object.entries(e.dataset)[0] ?? [];
  return key ? `[data-${key}="${value}"]` : e.id ? `#${e.id}` : '';
}

async function copyLink(field: HTMLInputElement, button: HTMLButtonElement): Promise<void> {
  let ok = true;
  try {
    await navigator.clipboard.writeText(field.value);
  } catch {
    field.select();
    ok = document.execCommand('copy'); // the clipboard above needs a permission some browsers refuse
  }
  button.textContent = ok ? 'Copied' : 'Press Ctrl+C';
  setTimeout(() => (button.textContent = 'Copy link'), 2500);
}

/** This tab first, so that two tabs of one browser can be two players. The other one outlives the tab. */
const STORES = [() => sessionStorage, () => localStorage];

const remembered = (key: string): string | null => stored(() => sessionStorage.getItem(key)) ?? stored(() => localStorage.getItem(key));

/** Private windows may refuse storage; nothing here depends on it. */
function stored<T>(use: () => T): T | null {
  try {
    return use();
  } catch {
    return null;
  }
}

/** Loads the page again and comes back to this match. */
function refresh(code: string): void {
  history.replaceState(null, '', inviteLink(code));
  location.reload();
}
