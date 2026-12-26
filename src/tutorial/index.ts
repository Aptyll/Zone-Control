import { ST } from '../config';
import type { Game } from '../game';
import { mountParts } from '../menu/pages';
import type { Camera } from '../render/camera';
import type { Reach, Square } from '../render/reach';
import type { Scenario } from '../scenario';
import type { SimEvent } from '../sim/entities';
import type { World } from '../sim/world';
import { drawFace } from '../ui/news';
import { TutorialDirector, type Anchor, type TutorialHost } from './director';
import { markTutorialDone } from './done';
import { circles, drawAnchors, squares } from './draw';
import { LOOK, frame, inView, type Spot } from './frame';
import { centroid, countCombat, setupTutorialWorld } from './setup';
import { TutorialUi, lastCard } from './ui';

export { onTutorialDone, tutorialDone } from './done';

/** The guided first match, run as a Scenario on top of a normal Game. */
export class TutorialScenario implements Scenario {
  readonly id = 'tutorial';
  readonly mode = 'teams';
  readonly hidesTips = true;
  readonly hidesExpert = true;
  /** From the lesson about them on. */
  get signals(): boolean {
    const d = this.director;
    return !!d && d.index >= d.indexOf('call');
  }
  director: TutorialDirector | null = null;
  private ui: TutorialUi | null = null;
  private time = 0;
  private completed = false;
  private focusKey = '';
  /** The camera's way to what a lesson is about, and how much of it is done. */
  private glide: { from: Spot & { zoom: number }; to: Spot & { zoom: number }; done: number } | null = null;
  /** How close it went last, times what a match starts with. */
  private closeness = 1;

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
      inView: (x, y) => inView(g.cam, x, y),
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
      draw: (about, size) => drawFace(this.game.hud!.about(about), size),
      onExit: () => this.exit(),
    });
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
    hud.end.showCard(lastCard(d, {
      onExit: () => this.exit(),
      onPlay: () => this.playRealMatch(),
      onAgain: () => startTutorial(game),
      mountParts: (el) => mountParts('tutorial', el, { game, menu: hud.menu }),
    }));
  }

  /**
   * New players do not know how to scroll yet, so when a step starts (or its marker appears) somewhere off screen,
   * the camera glides there. The player can still move it freely afterwards, and keeps a zoom of their own.
   */
  private updateCamera(dt: number): void {
    const d = this.director!;
    const cam = this.game.cam;
    const target = d.phase === 'active' && !d.step?.freeCamera ? d.anchors().find((a) => a.kind !== 'hud') : undefined;
    const key = `${d.index}:${target ? 1 : 0}`;
    if (key !== this.focusKey) {
      this.focusKey = key;
      const { close = 1, along = () => centroid(this.game.world, this.game.human) } = d.step?.camera ?? {};
      const theirs = !this.glide && Math.abs(cam.zoom / cam.startZoom / this.closeness - 1) > LOOK.near;
      const to = target && frame(cam, target, along(d.ctx), theirs ? cam.zoom : cam.startZoom * close);
      if (to) this.glide = { from: { x: cam.x, y: cam.y, zoom: cam.zoom }, to, done: 0 };
    }
    if (!this.glide || !dt) return;
    const { from, to } = this.glide;
    const done = Math.min(1, this.glide.done + dt / LOOK.glide);
    this.glide.done = done;
    const k = done * done * (3 - 2 * done);
    cam.zoom = from.zoom * (to.zoom / from.zoom) ** k;
    cam.x = from.x + (to.x - from.x) * k;
    cam.y = from.y + (to.y - from.y) * k;
    cam.clamp();
    if (done < 1) return;
    this.glide = null;
    this.closeness = cam.zoom / cam.startZoom;
  }

  /** What the current lesson points at. */
  private get anchors(): Anchor[] {
    const d = this.director;
    return d?.phase === 'active' ? d.anchors() : [];
  }

  circles(): Reach[] {
    return circles(this.anchors, this.time);
  }

  squares(): Square[] {
    return squares(this.anchors, this.time);
  }

  drawWorld(ctx: CanvasRenderingContext2D, cam: Camera): void {
    const pinned = (a: { x: number; y: number; r: number }) => this.game.signals.list.some((m) => Math.hypot(m.x - a.x, m.y - a.y) < a.r);
    drawAnchors(ctx, cam, this.anchors.map((a) => (a.kind === 'point' && pinned(a) ? { ...a, below: true } : a)), this.time);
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
