import { CONTROLS, MAP } from '../config';

const Z = CONTROLS.zoom;

const between = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/**
 * A look across the board from low down, for the scene behind the menu. Points are [x, height, y]. Only the three.js
 * view knows it. The screen-to-world math of `Camera` does not hold while it is set, so nothing may be clicked then.
 */
export interface Shot {
  eye: [number, number, number];
  at: [number, number, number];
  /** Vertical opening in degrees. */
  fov: number;
  /** Where `at` sits in the window: how far from the middle, as a share of its size. */
  shift: [number, number];
  /** Nothing further from `at` than this is drawn. */
  reach: number;
  /** The floor sinks into the haze at the horizon between these two distances from `at`. */
  fade: [number, number];
}

/**
 * The middle of a view that is `half` wide to each side and begins at the edge of the board nearest to `home`, `before`
 * or `after` it. `home` stays at least `clear` inside, also in a small window.
 */
export function cornerView(home: number, half: number, before: number, after: number, clear: number): number {
  const mid = MAP.size / 2;
  const at = home < mid ? Math.min(mid, half - before) : Math.max(mid, MAP.size + after - half);
  const room = Math.max(0, half - clear);
  return between(at, home - room, home + room);
}

export class Camera {
  x = MAP.size / 2;
  y = MAP.size / 2;
  w = 800; // viewport size in CSS pixels
  h = 600;
  /** Pixels at the bottom of the viewport that the console covers. */
  covered = 0;
  /** Pixels at the left that the settings cover. The picture moves over for them, see `viewOffset`. */
  aside = 0;
  /**
   * Vertical screen scale of the ground plane. 1 is straight top-down (Canvas 2D).
   * A tilted orthographic view sets this to sin(pitch), so every screen-to-world
   * conversion stays linear and input code needs no special cases.
   */
  ky = 1;
  minZoom = Z.min;
  maxZoom = Z.max;
  /** What a match starts with. */
  startZoom = Z.start;

  private z = Z.start;
  /** Where a smooth zoom is heading, and the spot on the screen that stays put on the way. */
  private goal = Z.start;
  private pin = { x: 0, y: 0 };

  /** Pixels per world unit. Setting it jumps there and ends a smooth zoom. */
  get zoom(): number {
    return this.z;
  }
  set zoom(v: number) {
    this.z = this.goal = v;
  }
  /** Set while the board is seen from low down. `zoom` then only says how detailed the models have to be. */
  shot: Shot | null = null;

  sx(wx: number): number {
    return (wx - this.x) * this.z + this.w / 2;
  }
  sy(wy: number): number {
    return (wy - this.y) * this.z * this.ky + this.h / 2;
  }
  wx(sx: number): number {
    return (sx - this.w / 2) / this.z + this.x;
  }
  wy(sy: number): number {
    return (sy - this.h / 2) / (this.z * this.ky) + this.y;
  }

  /** World-space bounds of the view, with a margin in world units. */
  bounds(margin = 0): { x0: number; y0: number; x1: number; y1: number } {
    if (this.shot) {
      const [x, , y] = this.shot.at;
      const r = this.shot.reach + margin;
      return { x0: x - r, y0: y - r, x1: x + r, y1: y + r };
    }
    const hw = this.w / 2 / this.z + margin;
    const hh = this.h / 2 / (this.z * this.ky) + margin;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }

  /** The part of the world the player can see: the view without what lies behind the console. */
  visible(): { x0: number; y0: number; x1: number; y1: number } {
    return { ...this.bounds(), y1: this.wy(this.h - this.covered) };
  }

  /** The place in the middle of that. */
  middle(): { x: number; y: number } {
    const { x0, y0, x1, y1 } = this.visible();
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  }

  /** Shows a place in the middle of what the player can see. */
  look(x: number, y: number): void {
    this.x = x;
    this.y = y + this.covered / 2 / (this.z * this.ky);
    this.clamp();
  }

  /** Moves this share of the way to where `look` would go. */
  approach(x: number, y: number, share: number): void {
    const from = { x: this.x, y: this.y };
    this.look(x, y);
    this.x = from.x + (this.x - from.x) * share;
    this.y = from.y + (this.y - from.y) * share;
  }

  /** Keeps the zoom in range and the board on the screen: only a strip of the view may lie beyond its edge. */
  clamp(): void {
    const z = between(this.z, this.minZoom, this.maxZoom);
    if (z !== this.z) this.zoom = z;
    const out = CONTROLS.beyond;
    const seen = this.h - this.covered;
    const kz = this.z * this.ky;
    const x = ((0.5 - out) * this.w) / this.z;
    this.x = between(this.x, x, MAP.size - x);
    this.y = between(this.y, (this.h / 2 - out * seen) / kz, MAP.size - ((1 - out) * seen - this.h / 2) / kz);
  }

  /**
   * After the window changed. A bigger window shows the same ground larger, so everybody sees equally much of the
   * fight, and a big screen gets a better picture instead of tiny soldiers.
   */
  fit(): void {
    const k = Math.min(Z.grow, Math.max(1, this.h / Z.window));
    const change = (Z.start * k) / this.startZoom;
    this.startZoom = Z.start * k;
    this.maxZoom = Z.max * k;
    this.zoom *= change;
    this.clamp();
  }

  /** Zooms at once and keeps the place under this spot of the screen where it is. */
  zoomAt(factor: number, sx: number, sy: number): void {
    this.to(this.z * factor, sx, sy);
    this.goal = this.z;
  }

  /** The same, spread over the next frames. Several in a row add up. */
  zoomSmoothly(factor: number, sx: number, sy: number): void {
    this.goal = between(this.goal * factor, this.minZoom, this.maxZoom);
    this.pin = { x: sx, y: sy };
  }

  /** Every frame, with the seconds since the last one. */
  update(dt: number): void {
    if (this.z === this.goal) return;
    const next = this.z * (this.goal / this.z) ** (1 - Math.exp(-dt / Z.glide));
    this.to(Math.abs(next / this.goal - 1) < 0.001 ? this.goal : next, this.pin.x, this.pin.y);
  }

  private to(zoom: number, sx: number, sy: number): void {
    const wx = this.wx(sx);
    const wy = this.wy(sy);
    this.z = between(zoom, this.minZoom, this.maxZoom);
    this.x = wx - (sx - this.w / 2) / this.z;
    this.y = wy - (sy - this.h / 2) / (this.z * this.ky);
    this.clamp();
  }
}
