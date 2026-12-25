import type { Game } from '../game';
import { isFullscreen } from '../settings/fullscreen';
import { actionFor, keyFor, keyName } from '../settings/keys';
import { cameraSpeed, edgeScroll, zoomSpeed } from '../settings/list';

const EDGE = 14; // px from the window edge that triggers edge scrolling
const PAN_SPEED = 900; // px per second
const ZOOM_STEP = 1.12; // per notch of the mouse wheel
const DRAG_THRESHOLD = 6;
/** Where Esc is ours in fullscreen, holding it leaves fullscreen. That takes less than this many milliseconds. */
const ESC_HOLD = 3000;

export type Mode =
  | { kind: 'normal' }
  | { kind: 'attack' }
  | { kind: 'patrol' }
  | { kind: 'load' }
  | { kind: 'build'; struct: number }
  | { kind: 'repair' }
  | { kind: 'nuke' };

export class Input {
  private game: Game;
  private canvas: HTMLCanvasElement;
  private mm: HTMLCanvasElement;
  mouseX = -1;
  mouseY = -1;
  mouseInside = false;
  private keys = new Set<string>();
  private mmDragging = false;
  /** Active box selection in screen px, or null. */
  box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  private boxStart: { x: number; y: number } | null = null;
  mode: Mode = { kind: 'normal' };
  private lastKeyTime: Record<string, number> = {};
  private escapedAt = -Infinity;

  constructor(game: Game, canvas: HTMLCanvasElement, minimap: HTMLCanvasElement) {
    this.game = game;
    this.canvas = canvas;
    this.mm = minimap;
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(keyName(e)));
    window.addEventListener('blur', () => this.keys.clear());
    // some browsers keep Esc for themselves in fullscreen, so leaving fullscreen counts as pressing it
    document.addEventListener('fullscreenchange', () => {
      const pressed = performance.now() - this.escapedAt < ESC_HOLD;
      if (!isFullscreen() && !pressed && this.game.playing && !this.game.hud?.screenOpen) this.escape();
    });
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseInside = true;
      if (!(e.buttons & 1)) this.dropDrag(); // the button was released where we could not see it
      if (this.mmDragging) this.minimapJump(e);
      if (this.boxStart) {
        const dx = Math.abs(e.clientX - this.boxStart.x);
        const dy = Math.abs(e.clientY - this.boxStart.y);
        if (this.box || dx > DRAG_THRESHOLD || dy > DRAG_THRESHOLD) {
          this.box = { x0: this.boxStart.x, y0: this.boxStart.y, x1: e.clientX, y1: e.clientY };
        }
      }
    });
    document.addEventListener('mouseleave', () => (this.mouseInside = false));
    window.addEventListener('mouseup', (e) => this.onMouseUp(e));
    window.addEventListener('contextmenu', (e) => {
      if (!inTextField(e)) e.preventDefault(); // people paste a match code with it
    });
    canvas.addEventListener('mousedown', (e) => this.onCanvasDown(e));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.game.cam.zoomAt((e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP) ** zoomSpeed.value, e.clientX, e.clientY);
    }, { passive: false });
    minimap.addEventListener('mousedown', (e) => this.onMinimapDown(e));
  }

  // ------------------------------------------------------------------ minimap

  private minimapWorld(e: MouseEvent): [number, number] {
    const rect = this.mm.getBoundingClientRect();
    const k = this.game.minimap.size / rect.width; // the HUD can be scaled
    return this.game.minimap.toWorld((e.clientX - rect.left) * k, (e.clientY - rect.top) * k);
  }

  private minimapJump(e: MouseEvent): void {
    const [wx, wy] = this.minimapWorld(e);
    this.game.cam.x = wx;
    this.game.cam.y = wy;
    this.game.cam.clamp();
  }

  private onMinimapDown(e: MouseEvent): void {
    e.preventDefault();
    if (!this.game.playing) return;
    const [wx, wy] = this.minimapWorld(e);
    if (e.button === 0) {
      if (this.mode.kind === 'attack') {
        this.game.commandAttackMove(wx, wy, e.shiftKey);
        if (!e.shiftKey) this.setMode({ kind: 'normal' });
        return;
      }
      if (this.mode.kind === 'patrol') {
        this.game.commandPatrol(wx, wy, e.shiftKey);
        if (!e.shiftKey) this.setMode({ kind: 'normal' });
        return;
      }
      if (this.mode.kind === 'nuke') {
        this.game.commandNuke(wx, wy);
        this.setMode({ kind: 'normal' });
        return;
      }
      this.mmDragging = true;
      this.minimapJump(e);
    } else if (e.button === 2) {
      if (this.mode.kind !== 'normal') this.setMode({ kind: 'normal' });
      else this.game.commandSmart(wx, wy, true, e.shiftKey);
    }
  }

  // ------------------------------------------------------------------ canvas mouse

  private onCanvasDown(e: MouseEvent): void {
    e.preventDefault();
    if (!this.game.playing) return;
    const wx = this.game.cam.wx(e.clientX);
    const wy = this.game.cam.wy(e.clientY);
    if (e.button === 0) {
      switch (this.mode.kind) {
        case 'attack':
          this.game.commandAttackClick(wx, wy, e.shiftKey);
          if (!e.shiftKey) this.setMode({ kind: 'normal' });
          return;
        case 'patrol':
          this.game.commandPatrol(wx, wy, e.shiftKey);
          if (!e.shiftKey) this.setMode({ kind: 'normal' });
          return;
        case 'load':
          if (this.game.commandLoad(wx, wy) && !e.shiftKey) this.setMode({ kind: 'normal' });
          return;
        case 'build':
          if (this.game.commandBuild(this.mode.struct, wx, wy) && !e.shiftKey) this.setMode({ kind: 'normal' });
          return;
        case 'repair':
          this.game.builderSmart(this.game.selectedBuilders(), wx, wy);
          this.setMode({ kind: 'normal' });
          return;
        case 'nuke':
          if (this.game.commandNuke(wx, wy)) this.setMode({ kind: 'normal' });
          return;
      }
      this.boxStart = { x: e.clientX, y: e.clientY };
      this.box = null;
    } else if (e.button === 2) {
      if (this.mode.kind !== 'normal') {
        this.setMode({ kind: 'normal' });
        return;
      }
      this.game.commandSmart(wx, wy, false, e.shiftKey);
    }
  }

  private onMouseUp(e: MouseEvent): void {
    this.mmDragging = false;
    if (e.button !== 0 || !this.boxStart) return;
    const start = this.boxStart;
    this.boxStart = null;
    const cam = this.game.cam;
    if (this.box) {
      const b = this.box;
      this.box = null;
      this.game.selectBox(
        cam.wx(Math.min(b.x0, b.x1)), cam.wy(Math.min(b.y0, b.y1)),
        cam.wx(Math.max(b.x0, b.x1)), cam.wy(Math.max(b.y0, b.y1)), e.shiftKey,
      );
    } else {
      this.game.selectAt(cam.wx(start.x), cam.wy(start.y), e.shiftKey, e.detail >= 2);
    }
  }

  private dropDrag(): void {
    this.mmDragging = false;
    this.box = this.boxStart = null;
  }

  /** Leaves an aiming mode once nothing that could carry out the order is selected any more. */
  private checkMode(): void {
    const g = this.game;
    const kind = this.mode.kind;
    if (kind === 'normal') return;
    if (kind === 'attack' || kind === 'patrol' ? g.selectionHasArmy() : kind === 'load' ? g.selectedBunkers().length : g.selectionHasBuilder()) return;
    this.setMode({ kind: 'normal' });
  }

  setMode(m: Mode): void {
    this.mode = m;
    this.canvas.style.cursor = m.kind === 'normal' ? 'default' : 'crosshair';
    this.game.hud?.onModeChange();
  }

  // ------------------------------------------------------------------ keyboard

  private onKeyDown(e: KeyboardEvent): void {
    if (inTextField(e)) return;
    const key = keyName(e);
    this.keys.add(key);
    const g = this.game;
    // in the menus these keys move between the buttons and press them; in a match they must not press the last button clicked again
    if (g.playing && !g.hud?.screenOpen && (key.startsWith('Arrow') || key === ' ' || key === 'Tab' || key === 'Enter')) e.preventDefault();
    if (key === 'Escape') {
      if (!e.repeat) this.escape();
      return;
    }
    if (!g.playing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (g.hud?.screenOpen) {
      // the match is covered: only leaving the menu and sound still work
      if (key === 'P') g.hud.closeOverlays();
      if (actionFor('global', key) === 'mute') g.hud.toggleMute();
      return;
    }
    const now = performance.now();
    const double = now - (this.lastKeyTime[key] ?? 0) < 350;
    this.lastKeyTime[key] = now;

    switch (actionFor('global', key)) {
      case 'army':
        g.selectArmy();
        if (double) g.centerOnSelection();
        return;
      case 'bunkers':
        g.selectBunkers();
        if (double) g.centerOnSelection();
        return;
      case 'builder':
        g.selectBuilders();
        if (double) g.centerOnSelection();
        return;
      case 'upgrades':
        g.hud?.toggleUpgrades();
        return;
      case 'howitzers':
        g.selectHowitzers();
        if (double) g.centerOnSelection();
        return;
      case 'center':
        g.centerOnSelection();
        return;
      case 'board':
        // steps through the kinds of units in a mixed selection; otherwise shows or hides the scoreboard
        if (!g.nextSubgroup()) g.hud?.toggleBoard();
        return;
      case 'mute':
        g.hud?.toggleMute();
        return;
      case undefined:
        // everything else belongs to the command card. P also pauses when no button uses it, like Esc
        if (!g.hud?.handleCardKey(key) && key === 'P') g.togglePause();
    }
  }

  /** Closes or cancels the topmost thing. Only when there is none does it open the menu. */
  private escape(): void {
    const g = this.game;
    this.escapedAt = performance.now();
    this.dropDrag();
    if (g.hud?.closeOverlays()) return;
    if (this.mode.kind !== 'normal') this.setMode({ kind: 'normal' });
    else g.togglePause();
  }

  update(dt: number): void {
    if (!this.game.playing) return;
    this.checkMode();
    const cam = this.game.cam;
    let dx = 0;
    let dy = 0;
    if (this.keys.has(keyFor('left'))) dx -= 1;
    if (this.keys.has(keyFor('right'))) dx += 1;
    if (this.keys.has(keyFor('up'))) dy -= 1;
    if (this.keys.has(keyFor('down'))) dy += 1;
    if (edgeScroll.value && this.mouseInside && !this.mmDragging && !this.boxStart && document.hasFocus()) {
      if (this.mouseX <= EDGE) dx -= 1;
      if (this.mouseX >= cam.w - EDGE) dx += 1;
      if (this.mouseY <= EDGE) dy -= 1;
      if (this.mouseY >= cam.h - EDGE) dy += 1;
    }
    if (dx || dy) {
      const step = (PAN_SPEED * cameraSpeed.value * dt) / cam.zoom;
      cam.x += dx * step;
      cam.y += dy * step;
      cam.clamp();
    }
  }

  /** World position under the mouse. */
  mouseWorld(): [number, number] {
    return [this.game.cam.wx(this.mouseX), this.game.cam.wy(this.mouseY)];
  }
}

const inTextField = (e: Event): boolean => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
