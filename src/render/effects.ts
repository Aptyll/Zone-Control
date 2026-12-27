import type { UnitType } from '../config';
import type { Camera } from './camera';
import { FEEDBACK, drawFlourish, drawMarker, type Flourish, type Marker, type OrderKind, type Spot } from './feedback';
import { openAt, type Words } from './words';

const MAX_PARTICLES = 5000;
/** Seconds the streak of a shot that hits at once takes to reach its target. */
const SHOT_SECONDS = 0.055;

/** `who` stands in front of the text, a little smaller: whose it is when it is not the player's. */
export interface FloatingText { x: number; y: number; text: string; t: number; dur: number; color: string; size: number; who: string }

/** The streak of a shot that hit the moment it was fired, from gun to target. */
export interface QuickShot { owner: number; type: UnitType; sx: number; sy: number; x: number; y: number; t: number; dur: number }

/** Client side visual effects: particles, rings, floating text. Never affects the simulation. */
export class Effects {
  n = 0;
  x = new Float32Array(MAX_PARTICLES);
  y = new Float32Array(MAX_PARTICLES);
  vx = new Float32Array(MAX_PARTICLES);
  vy = new Float32Array(MAX_PARTICLES);
  life = new Float32Array(MAX_PARTICLES);
  maxLife = new Float32Array(MAX_PARTICLES);
  size = new Float32Array(MAX_PARTICLES);
  color: string[] = new Array(MAX_PARTICLES).fill('#fff');

  rings: Array<{ x: number; y: number; r0: number; r1: number; t: number; dur: number; color: string; width: number }> = [];
  texts: FloatingText[] = [];
  /** Whether those and the markers of orders are drawn: not while the world is only something to look at. */
  marks = true;
  flashes: Array<{ x: number; y: number; r: number; t: number; dur: number; color: string }> = [];
  /** Burns a nuke leaves, for the 2D renderer. The three.js one draws its own. */
  burns: Array<{ x: number; y: number; r: number; t: number; dur: number }> = [];
  /** For the 2D renderer. The three.js one draws its own. */
  shots: QuickShot[] = [];
  markers: Marker[] = [];
  flourishes: Flourish[] = [];
  /** Seconds since a click on a spot where the building at the mouse cannot stand. */
  refused = Infinity;
  shake = 0;

  particle(x: number, y: number, vx: number, vy: number, life: number, size: number, color: string): void {
    let i = this.n;
    if (i >= MAX_PARTICLES) {
      i = (Math.random() * MAX_PARTICLES) | 0; // overwrite a random one when saturated
    } else {
      this.n++;
    }
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.color[i] = color;
  }

  burst(x: number, y: number, count: number, speed: number, life: number, size: number, color: string): void {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.3 + Math.random() * 0.7);
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + Math.random() * 0.4), size * (0.6 + Math.random() * 0.6), color);
    }
  }

  ring(x: number, y: number, r0: number, r1: number, dur: number, color: string, width = 0.3): void {
    this.rings.push({ x, y, r0, r1, t: 0, dur, color, width });
  }

  flash(x: number, y: number, r: number, dur: number, color: string): void {
    this.flashes.push({ x, y, r, t: 0, dur, color });
  }

  shot(owner: number, type: UnitType, sx: number, sy: number, x: number, y: number): void {
    this.shots.push({ owner, type, sx, sy, x, y, t: 0, dur: SHOT_SECONDS });
  }

  text(x: number, y: number, text: string, color: string, size = 1, dur = 1.1, who = ''): FloatingText {
    const t = { x, y, text, t: 0, dur, color, size, who };
    this.texts.push(t);
    return t;
  }

  /** Shows where an order landed. `size` is the radius of what was clicked, 0 for bare ground. Only the newest order shows. */
  marker(at: Readonly<Spot>, kind: OrderKind, size = 0): void {
    this.markers = [{ at, t: 0, kind, size }];
  }

  /** The order just given came from the minimap, where the player is looking: its mark has to show there too. */
  givenOnMinimap(): void {
    for (const m of this.markers) if (!m.t) m.onMap = true;
  }

  /** Something the player owns at this spot was improved. A spot that is still showing one is left alone. */
  flourish(x: number, y: number, color: string): void {
    if (!this.flourishes.some((f) => f.x === x && f.y === y)) this.flourishes.push({ x, y, t: 0, color });
  }

  update(dt: number): void {
    this.refused += dt;
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      const l = this.life[i] - dt;
      if (l <= 0) continue;
      this.life[w] = l;
      this.maxLife[w] = this.maxLife[i];
      const drag = 1 - 2.5 * dt;
      this.vx[w] = this.vx[i] * drag;
      this.vy[w] = this.vy[i] * drag;
      this.x[w] = this.x[i] + this.vx[w] * dt;
      this.y[w] = this.y[i] + this.vy[w] * dt;
      this.size[w] = this.size[i];
      this.color[w] = this.color[i];
      w++;
    }
    this.n = w;
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.dur);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter((t) => t.t < t.dur);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter((f) => f.t < f.dur);
    // even at a low frame rate every shot shows once on its way
    for (const s of this.shots) s.t = s.t ? s.t + dt : Math.min(dt, s.dur / 2);
    this.shots = this.shots.filter((s) => s.t < s.dur);
    for (const m of this.markers) m.t += dt;
    for (const b of this.burns) b.t += dt;
    this.burns = this.burns.filter((b) => b.t < b.dur);
    this.markers = this.markers.filter((m) => m.t < FEEDBACK.marker.seconds);
    for (const f of this.flourishes) f.t += dt;
    this.flourishes = this.flourishes.filter((f) => f.t < FEEDBACK.upgrade.everySeconds);
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }

  /** Marks on the floor. Draw before units. */
  drawBurns(ctx: CanvasRenderingContext2D, cam: Camera): void {
    for (const b of this.burns) {
      const x = cam.sx(b.x);
      const y = cam.sy(b.y);
      const r = b.r * cam.zoom;
      const g = ctx.createRadialGradient(x, y, r * 0.3, x, y, r);
      g.addColorStop(0, 'rgba(4,4,6,0.7)');
      g.addColorStop(0.55, 'rgba(4,4,6,0.38)');
      g.addColorStop(1, 'rgba(4,4,6,0)');
      ctx.globalAlpha = Math.min(1, (b.dur - b.t) / (b.dur * 0.4));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    ctx.globalAlpha = 1;
  }

  draw(ctx: CanvasRenderingContext2D, cam: Camera, words: readonly Words[]): void {
    this.drawGlow(ctx, cam);
    this.drawMarkers(ctx, cam, words);
  }

  /** Flashes, particles and rings. A GPU renderer draws these itself. */
  drawGlow(ctx: CanvasRenderingContext2D, cam: Camera): void {
    const z = cam.zoom;
    const b = cam.bounds(4);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const f of this.flashes) {
      if (f.x < b.x0 || f.x > b.x1 || f.y < b.y0 || f.y > b.y1) continue;
      const k = 1 - f.t / f.dur;
      const sx = cam.sx(f.x);
      const sy = cam.sy(f.y);
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, f.r * z);
      g.addColorStop(0, f.color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = k;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, f.r * z, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // particles, batched by colour
    const byColor = new Map<string, number[]>();
    for (let i = 0; i < this.n; i++) {
      const x = this.x[i];
      const y = this.y[i];
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      let arr = byColor.get(this.color[i]);
      if (!arr) byColor.set(this.color[i], (arr = []));
      arr.push(i);
    }
    for (const [color, idx] of byColor) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const i of idx) {
        const k = this.life[i] / this.maxLife[i];
        const s = Math.max(0.6, this.size[i] * z * k);
        ctx.rect(cam.sx(this.x[i]) - s / 2, cam.sy(this.y[i]) - s / 2, s, s);
      }
      ctx.fill();
    }
    for (const r of this.rings) {
      const k = r.t / r.dur;
      const rad = (r.r0 + (r.r1 - r.r0) * easeOut(k)) * z;
      ctx.globalAlpha = 1 - k;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1, r.width * z * (1 - k * 0.6));
      ctx.beginPath();
      ctx.arc(cam.sx(r.x), cam.sy(r.y), rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Command markers and floating text, which makes way for `words` of the HUD. */
  drawMarkers(ctx: CanvasRenderingContext2D, cam: Camera, words: readonly Words[], textYScale = 1): void {
    if (!this.marks) return;
    const z = cam.zoom;
    const b = cam.bounds(4);
    for (const m of this.markers) drawMarker(ctx, cam, m);
    for (const f of this.flourishes) drawFlourish(ctx, cam, f, textYScale);
    ctx.globalAlpha = 1;
    // floating text
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    for (const t of this.texts) {
      if (t.x < b.x0 || t.x > b.x1 || t.y < b.y0 || t.y > b.y1) continue;
      const k = t.t / t.dur;
      const sx = cam.sx(t.x);
      // quick at first, then it hangs there to be read
      const sy = cam.sy(t.y) - easeOut(k) * FEEDBACK.reward.rise * z;
      const grown = Math.min(1, 0.4 + (0.6 * t.t) / FEEDBACK.reward.pop);
      const px = Math.max(12, Math.min(26, 1.05 * z * t.size));
      const parts = [{ text: t.who, px: Math.max(12, px * FEEDBACK.reward.name), weight: 600 }, { text: t.text, px, weight: 700 }].filter((p) => p.text).map((p) => {
        const font = `${p.weight} ${Math.round(p.px)}px Rajdhani, system-ui, sans-serif`;
        ctx.font = font;
        return { text: p.text, font, wide: ctx.measureText(p.text).width };
      });
      const gap = 0.3 * px;
      const half = (parts.reduce((sum, p) => sum + p.wide, 0) + gap * (parts.length - 1)) / 2;
      ctx.globalAlpha = (k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3) * Math.min(...[-half, half].map((end) => openAt(words, sx + end, sy / textYScale)));
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      // textYScale undoes a vertical squash on the context so text stays upright
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(grown, textYScale * grown);
      ctx.fillStyle = t.color;
      let at = -half;
      for (const p of parts) {
        ctx.font = p.font;
        ctx.strokeText(p.text, at, 0.32 * px);
        ctx.fillText(p.text, at, 0.32 * px);
        at += p.wide + gap;
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}

function easeOut(t: number): number {
  return 1 - (1 - t) * (1 - t);
}
