import { DT, SIM_HZ, WATCHTOWER } from './config';
import { Camera } from './render/camera';
import { Minimap, type MinimapView } from './render/minimap';
import { Renderer } from './render/renderer';
import { Input } from './input/input';
import { World } from './sim/world';
import { startPositions } from './sim/map';
import { START } from './config';

export class Game {
  world: World;
  readonly cam = new Camera();
  readonly renderer: Renderer;
  readonly minimap: Minimap;
  readonly input: Input;
  readonly human = 0;
  private acc = 0;
  private last = 0;
  paused = false;
  private raf = 0;

  constructor(canvas: HTMLCanvasElement, minimapCanvas: HTMLCanvasElement) {
    this.world = new World();
    this.renderer = new Renderer(canvas, this.world);
    this.minimap = new Minimap(minimapCanvas, this.world);
    this.input = new Input(this, canvas, minimapCanvas);
    const [hx, hy] = startPositions(START.cornerInset)[this.human];
    this.cam.x = hx + 18;
    this.cam.y = hy - 12;
    this.renderer.resize(this.cam);
    window.addEventListener('resize', () => this.renderer.resize(this.cam));
  }

  start(): void {
    this.last = performance.now();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      this.frame(now);
    };
    this.raf = requestAnimationFrame(frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  private frame(now: number): void {
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (dt > 0.25) dt = 0.25; // avoid spiral of death after tab switches
    this.input.update(dt);
    if (!this.paused) {
      this.acc += dt;
      while (this.acc >= DT) {
        this.world.step();
        this.acc -= DT;
      }
    }
    const alpha = this.acc * SIM_HZ;
    this.render(alpha, dt);
  }

  private render(_alpha: number, dt: number): void {
    const r = this.renderer;
    r.time += dt;
    r.beginFrame();
    r.drawGround(this.cam);
    r.drawRocks(this.cam);
    r.drawWatchtower(this.cam, -1, WATCHTOWER.captureRadius);
    for (const s of this.world.structures) {
      if (!s.alive) continue;
      r.drawStructure(this.cam, s, { selected: false, spawnFrac: 0 });
    }
    const view: MinimapView = {
      structVisible: () => 1,
      unitVisible: () => true,
      fogCanvas: null,
      nukes: [],
      rally: null,
      pings: [],
    };
    this.minimap.draw(this.world, this.cam, view, r.time);
  }
}
