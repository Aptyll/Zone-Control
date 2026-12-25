import { ST, TUTORIAL } from '../config';
import type { Game } from '../game';
import { mountParts } from '../menu/pages';
import type { Camera } from '../render/camera';
import type { Scenario } from '../scenario';
import type { SimEvent } from '../sim/entities';
import type { World } from '../sim/world';
import { TutorialDirector, type TutorialHost } from './director';
import { SAFE, drawAnchors, readTheme, type TutorialTheme } from './draw';
import { centroid, countCombat, setupTutorialWorld } from './setup';
import { TutorialUi, lastCard } from './ui';

const DONE_KEY = 'zc-tutorial-done';

export function tutorialDone(): boolean {
  try {
    return localStorage.getItem(DONE_KEY) === '1';
  } catch {
    return false;
  }
}

const doneListeners = new Set<() => void>();

/** Runs when the player finishes the tutorial, also when they had finished it before. */
export const onTutorialDone = (f: () => void): void => void doneListeners.add(f);

function markTutorialDone(): void {
  try {
    localStorage.setItem(DONE_KEY, '1');
  } catch {
    /* storage can be blocked; the tutorial still works */
  }
  doneListeners.forEach((f) => f());
}

/** The guided first match, run as a Scenario on top of a normal Game. */
export class TutorialScenario implements Scenario {
  readonly id = 'tutorial';
  readonly mode = 'teams';
  readonly hidesTips = true;
  /** From the lesson about them on. */
  get signals(): boolean {
    const d = this.director;
    return !!d && d.index >= d.indexOf('call');
  }
  director: TutorialDirector | null = null;
  private ui: TutorialUi | null = null;
  private theme: TutorialTheme = readTheme();
  private time = 0;
  private completed = false;
  private focusKey = '';
  private pan: { x: number; y: number; zoom: number; left: number } | null = null;

  constructor(private game: Game) {}

  private host(): TutorialHost {
    const g = this.game;
    return {
      selectionHasArmy: () => g.selectionHasArmy(),
      selectionHasBuilder: () => g.selectionHasBuilder(),
      bunkersSelected: () => [...g.selStructs].some((id) => g.world.structures[id]?.type === ST.Bunker),
      upgradesOpen: () => !!g.hud?.upgradesOpen,
      inputMode: () => g.input.mode.kind,
      camera: () => ({ x: g.cam.x, y: g.cam.y }),
      inView: (x, y) => this.inView(x, y),
      armyShare: () => {
        const all = countCombat(g.world, g.human);
        return all ? g.selectedArmy().length / all : 0;
      },
      playerName: (id) => g.playerName(id),
      closeUpgrades: () => {
        if (g.hud?.upgradesOpen) g.hud.toggleUpgrades();
      },
      notice: (msg, kind) => g.hud?.notice(msg, kind ?? 'info'),
    };
  }

  setupWorld(world: World): void {
    const tw = setupTutorialWorld(world, this.game.human);
    this.director = new TutorialDirector(world, tw, this.host());
    this.director.start();
    this.ui?.dispose();
    this.ui = new TutorialUi(document.getElementById('hud') ?? document.body, {
      onSkip: () => this.director?.skip(),
      onButton: () => this.director?.onAction('button'),
      fillIcons: (el) => this.game.hud?.fillIcons(el),
      onExit: () => this.exit(),
    });
    this.theme = readTheme();
  }

  onEvent(ev: SimEvent): boolean {
    this.director?.onEvent(ev);
    // the last step shows its own card (finish)
    return ev.t === 'gameOver';
  }

  afterStep(): void {
    this.director?.afterStep();
  }

  onAction(name: string): void {
    this.director?.onAction(name);
  }

  update(dt: number): void {
    const d = this.director;
    if (!d) return;
    this.time += dt;
    d.update(dt);
    this.ui?.render(d);
    this.updateCamera(dt);
    if (d.phase === 'complete' && !this.completed) this.finish(d);
  }

  private finish(d: TutorialDirector): void {
    this.completed = true;
    markTutorialDone();
    try {
      localStorage.setItem('zc-tutorial-last', JSON.stringify(d.log));
    } catch {
      /* ignore */
    }
    const { game } = this;
    const hud = game.hud!;
    hud.end.showCard(lastCard(d, game.world.time, {
      onExit: () => this.exit(),
      onPlay: () => this.playRealMatch(),
      mountParts: (el) => mountParts('tutorial', el, { game, menu: hud.menu }),
    }));
  }

  /** `r` world units around the spot have to be clear as well. */
  private inView(x: number, y: number, r = 0): boolean {
    const cam = this.game.cam;
    const pad = r * cam.zoom;
    const sx = cam.sx(x);
    const sy = cam.sy(y);
    return sx - pad > SAFE.left && sx + pad < cam.w - SAFE.right && sy - pad > SAFE.top && sy + pad < cam.h - SAFE.bottom;
  }

  /**
   * New players do not know how to scroll yet, so when a step starts (or its marker appears) somewhere off screen,
   * glide the camera there. The player can still move it freely afterwards.
   */
  private updateCamera(dt: number): void {
    const d = this.director!;
    const cam = this.game.cam;
    const target = d.phase === 'active' && !d.step?.freeCamera ? d.anchors().find((a) => a.kind !== 'hud') : undefined;
    const key = `${d.index}:${target ? 1 : 0}`;
    if (key !== this.focusKey) {
      this.focusKey = key;
      if (target) {
        if (!this.inView(target.x, target.y, target.kind === 'point' ? target.r : 0)) {
          // frame the army and the target together when they fit, otherwise just the target
          const a = centroid(this.game.world, this.game.human);
          const viewW = (cam.w - SAFE.left - SAFE.right) / cam.zoom;
          const viewH = (cam.h - SAFE.top - SAFE.bottom) / cam.zoom;
          let x = target.x;
          let y = target.y;
          // zoom out a little if that keeps the player's own soldiers in view
          let zoom = cam.zoom;
          if (a) {
            const fit = Math.min(1, (viewW * 0.8) / Math.abs(a.x - x), (viewH * 0.8) / Math.abs(a.y - y));
            if (cam.zoom * fit >= TUTORIAL.minZoom) {
              zoom = cam.zoom * fit;
              x = (a.x + x) / 2;
              y = (a.y + y) / 2;
            }
          }
          // the prompt card covers the top, so center a bit below the middle of the screen
          const yOffset = (SAFE.top - SAFE.bottom) / 2 / zoom;
          this.pan = { x, y: y - yOffset, zoom, left: 0.9 };
        }
      }
    }
    if (this.pan && dt > 0) {
      const k = Math.min(1, dt * 5);
      cam.zoom += (this.pan.zoom - cam.zoom) * k;
      cam.x += (this.pan.x - cam.x) * k;
      cam.y += (this.pan.y - cam.y) * k;
      cam.clamp();
      this.pan.left -= dt;
      if (this.pan.left <= 0) this.pan = null;
    }
  }

  drawWorld(ctx: CanvasRenderingContext2D, cam: Camera): void {
    const d = this.director;
    if (!d || d.phase !== 'active') return;
    const pinned = (a: { x: number; y: number; r: number }) => this.game.signals.list.some((m) => Math.hypot(m.x - a.x, m.y - a.y) < a.r);
    drawAnchors(ctx, cam, d.anchors().map((a) => (a.kind === 'point' && pinned(a) ? { ...a, below: true } : a)), this.theme, this.time);
  }

  dispose(): void {
    this.ui?.dispose();
    this.ui = null;
  }

  private exit(): void {
    this.game.hud?.showStart();
  }

  private playRealMatch(): void {
    const g = this.game;
    try {
      localStorage.setItem('zc-difficulty', 'easy');
    } catch {
      /* ignore */
    }
    if (g.hud) g.hud.difficulty = 'easy';
    g.restart({ difficulty: 'easy' });
  }
}

export const tutorialRuns = (game: Game): boolean => game.scenario instanceof TutorialScenario;

/** Starts the tutorial match. */
export function startTutorial(game: Game): void {
  game.restart({ difficulty: 'easy' }, new TutorialScenario(game));
}
