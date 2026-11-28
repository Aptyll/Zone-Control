import type { Game } from '../game';

const EDGE = 14; // px from the window edge that triggers edge scrolling
const PAN_SPEED = 900; // px per second

export class Input {
  private game: Game;
  private canvas: HTMLCanvasElement;
  private mm: HTMLCanvasElement;
  mouseX = -1;
  mouseY = -1;
  mouseInside = false;
  private keys = new Set<string>();
  private mmDragging = false;

  constructor(game: Game, canvas: HTMLCanvasElement, minimap: HTMLCanvasElement) {
    this.game = game;
    this.canvas = canvas;
    this.mm = minimap;
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.key));
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseInside = true;
      if (this.mmDragging) this.minimapJump(e);
    });
    document.addEventListener('mouseleave', () => (this.mouseInside = false));
    window.addEventListener('mouseup', () => (this.mmDragging = false));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.game.cam.zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX, e.clientY);
    }, { passive: false });
    minimap.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (e.button === 0) {
        this.mmDragging = true;
        this.minimapJump(e);
      }
    });
  }

  private minimapJump(e: MouseEvent): void {
    const rect = this.mm.getBoundingClientRect();
    const [wx, wy] = this.game.minimap.toWorld(e.clientX - rect.left, e.clientY - rect.top);
    this.game.cam.x = wx;
    this.game.cam.y = wy;
    this.game.cam.clamp();
  }

  private onKeyDown(e: KeyboardEvent): void {
    this.keys.add(e.key);
    if (e.key.startsWith('Arrow')) e.preventDefault();
  }

  update(dt: number): void {
    const cam = this.game.cam;
    let dx = 0;
    let dy = 0;
    if (this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('ArrowDown')) dy += 1;
    if (this.mouseInside && !this.mmDragging && document.hasFocus()) {
      if (this.mouseX <= EDGE) dx -= 1;
      if (this.mouseX >= cam.w - EDGE) dx += 1;
      if (this.mouseY <= EDGE) dy -= 1;
      if (this.mouseY >= cam.h - EDGE) dy += 1;
    }
    if (dx || dy) {
      cam.x += (dx * PAN_SPEED * dt) / cam.zoom;
      cam.y += (dy * PAN_SPEED * dt) / cam.zoom;
      cam.clamp();
    }
    void this.canvas;
  }
}
