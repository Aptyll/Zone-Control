import { MAP } from '../config';

export class Camera {
  x = MAP.size / 2;
  y = MAP.size / 2;
  zoom = 14; // pixels per world unit
  w = 800; // viewport size in CSS pixels
  h = 600;
  readonly minZoom = 5;
  readonly maxZoom = 32;

  sx(wx: number): number {
    return (wx - this.x) * this.zoom + this.w / 2;
  }
  sy(wy: number): number {
    return (wy - this.y) * this.zoom + this.h / 2;
  }
  wx(sx: number): number {
    return (sx - this.w / 2) / this.zoom + this.x;
  }
  wy(sy: number): number {
    return (sy - this.h / 2) / this.zoom + this.y;
  }

  /** World-space bounds of the view, with a margin in world units. */
  bounds(margin = 0): { x0: number; y0: number; x1: number; y1: number } {
    const hw = this.w / 2 / this.zoom + margin;
    const hh = this.h / 2 / this.zoom + margin;
    return { x0: this.x - hw, y0: this.y - hh, x1: this.x + hw, y1: this.y + hh };
  }

  clamp(): void {
    const pad = 10;
    this.x = Math.min(MAP.size + pad, Math.max(-pad, this.x));
    this.y = Math.min(MAP.size + pad, Math.max(-pad, this.y));
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom));
  }

  zoomAt(factor: number, sx: number, sy: number): void {
    const wx = this.wx(sx);
    const wy = this.wy(sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    // keep the world point under the cursor fixed
    this.x = wx - (sx - this.w / 2) / this.zoom;
    this.y = wy - (sy - this.h / 2) / this.zoom;
    this.clamp();
  }
}
