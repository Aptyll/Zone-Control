import { HISTORY } from '../config';
import type { Game } from '../game';
import { version } from '../net/session';
import { saveTape } from '../replay/store';
import { worthWatching, type TapeWriter } from '../replay/tape';
import type { World } from '../sim/world';
import { saveDetails, saveMatch } from './matches';
import { detailsOf, outcome, recordOf, type MatchInfo, type Result } from './record';

/** Watches the game and puts every match into the match history. The tutorial and links for testing do not count. */
export class MatchRecorder {
  private world: World | null = null;
  private me = 0;
  private tape: TapeWriter | null = null;
  private info: Omit<MatchInfo, 'at' | 'result' | 'names'> | null = null;
  private names: () => MatchInfo['names'] = () => [];
  /** The match was decided for the player, who may still be watching the others. */
  private saved: MatchInfo | null = null;
  private finished = false;

  constructor(private readonly game: Game) {
    window.addEventListener('pagehide', () => this.leave());
  }

  /** The id of the match on screen, once it is in the history. */
  get id(): string | null {
    return this.saved?.id ?? null;
  }

  /** Runs every frame. Call it first before showing something about the match that has just ended. */
  update(): void {
    const g = this.game;
    if (this.world !== (g.playing ? g.world : null)) this.follow();
    const w = this.world;
    if (!w || !this.info || this.finished) return;
    const result = this.saved ? null : outcome(w, this.me);
    if (result) this.save(w, result);
    if (this.saved && w.winner >= 0) {
      this.finished = true;
      if (!result) this.goOn(w, this.saved); // the match went on after the player's team was out
    }
  }

  /** Another match is on screen, or none. */
  private follow(): void {
    const g = this.game;
    const { online } = g;
    const id = online ? `online-${online.setup.seed.toString(36)}-${online.seat}` : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    if (!online || id !== this.info?.id) this.leave(); // else the same match, played again to catch up with it
    this.world = g.playing ? g.world : null;
    this.saved = null;
    this.finished = false;
    this.info = null;
    if (!this.world || g.replay || g.scenario || g.options.fixedCorners) return;
    this.me = g.human;
    this.tape = g.tape;
    this.info = online
      ? { id, kind: online.quick ? 'quick' : 'friends', difficulty: online.setup.difficulty }
      : { id, kind: 'solo', difficulty: g.options.difficulty };
    this.names = () => (online ? [...online.sim.names] : g.world.players.map(() => null));
  }

  /** The player goes away: from the match, or from the page. */
  private leave(): void {
    const w = this.world;
    if (!w || !this.info || this.finished) return;
    if (this.saved) this.goOn(w, this.saved);
    else if (w.time >= HISTORY.minSeconds) this.save(w, 'left');
  }

  /** Saves again what the player watched after the match was decided for them. */
  private goOn(w: World, info: MatchInfo): void {
    saveDetails(detailsOf(w, this.me, info));
    this.keepTape(info);
  }

  private keepTape(info: MatchInfo): void {
    const tape = this.tape?.tape(info.id, version, info.names);
    if (tape && worthWatching(tape)) void saveTape(tape);
  }

  private save(w: World, result: Result): void {
    const info: MatchInfo = { ...this.info!, at: Date.now(), result, names: this.names() };
    if (result !== 'left') this.saved = info;
    saveMatch(recordOf(w, this.me, info), detailsOf(w, this.me, info));
    this.keepTape(info);
  }
}
