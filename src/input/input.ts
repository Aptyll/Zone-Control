import type { Game } from '../game';
import { actionFor, keyFor, keyName } from '../settings/keys';
import { cameraSpeed, edgeScroll, zoomSpeed } from '../settings/list';
import { uiScale } from '../settings/uiScale';
import type { SignalKind } from '../sim/entities';
import { SIGNAL_STYLE } from '../team/draw';

const EDGE = 14; // px from the window edge that triggers edge scrolling
const PAN_SPEED = 900; // px per second
const ZOOM_STEP = 1.12; // per notch of the mouse wheel
const DRAG_THRESHOLD = 6;
const DOUBLE_TAP = 350; // ms

/** What a left-click does. Anything but `normal` is an order that waits for its target. */
export type Mode =
  | { kind: 'normal' }
  | { kind: 'move' | 'attack' | 'patrol' | 'rally' | 'load' | 'repair' | 'nuke' }
  | { kind: 'build'; struct: number }
  /** Points the partner at a spot. `auto` goes by what is there. */
  | { kind: 'signal'; signal: SignalKind | 'auto' };

/** Who has to stay selected while an order waits. The order ends with them. */
const NEEDS: Record<Mode['kind'], (g: Game) => boolean> = {
  normal: () => true,
  move: (g) => g.selection.size > 0,
  attack: (g) => g.selectionHasArmy(),
  patrol: (g) => g.selectionHasArmy(),
  rally: (g) => g.selectedBunkers().length > 0,
  load: (g) => g.selectedBunkers().length > 0,
  build: (g) => g.selectionHasBuilder(),
  repair: (g) => g.selectionHasBuilder(),
  nuke: (g) => g.selectionHasBuilder(),
  signal: (g) => g.canSignal,
};

/** Orders that can be aimed on the minimap. With the others a click there still moves the camera. */
const ON_MINIMAP = new Set<Mode['kind']>(['move', 'attack', 'patrol', 'rally', 'nuke', 'signal']);

/** Orders that end after one click, even with Shift. */
const ONCE = new Set<Mode['kind']>(['repair', 'nuke', 'signal']);

const SELECT: Record<string, (g: Game) => void> = {
  army: (g) => g.selectArmy(),
  bunkers: (g) => g.selectBunkers(),
  builder: (g) => g.selectBuilders(),
  howitzers: (g) => g.selectHowitzers(),
};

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
  /** Shift has kept the current order going for another target. */
  private chained = false;
  private lastGroup = { id: '', at: 0 };
  /** Where Alt and the left button were pressed: a signal that waits for the button to be let go. */
  private pointing: { x: number; y: number } | null = null;

  constructor(game: Game, canvas: HTMLCanvasElement, minimap: HTMLCanvasElement) {
    this.game = game;
    this.canvas = canvas;
    this.mm = minimap;
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => {
      this.keys.delete(keyName(e));
      if (e.key === 'Alt' && this.game.playing) e.preventDefault(); // on Windows it would move the focus to the browser's menu
      if (e.key === 'Shift') this.endChain();
      if (actionFor('global', keyName(e)) === 'board') this.game.hud?.board.peek(false);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.endChain();
      this.dropDrag();
      this.game.hud?.board.peek(false);
    });
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseInside = true;
      if (!(e.buttons & 1)) this.dropDrag(); // the button was released where we could not see it
      if (this.pointing) this.game.hud?.team.wheel.move(e.clientX, e.clientY);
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
      if (e.altKey && this.point(e, wx, wy)) return;
      if (ON_MINIMAP.has(this.mode.kind)) return this.aim(wx, wy, e.shiftKey, true);
      this.mmDragging = true;
      this.minimapJump(e);
    } else if (e.button === 2) {
      if (this.cancel()) return;
      this.game.commandSmart(wx, wy, true, e.shiftKey);
    }
  }

  // ------------------------------------------------------------------ canvas mouse

  private onCanvasDown(e: MouseEvent): void {
    e.preventDefault();
    if (!this.game.playing) return;
    const wx = this.game.cam.wx(e.clientX);
    const wy = this.game.cam.wy(e.clientY);
    if (e.button === 0) {
      const far = this.game.signals.edgeAt(e.clientX, e.clientY, SIGNAL_STYLE.clickReach * uiScale());
      if (far) return this.game.lookAt(far.x, far.y);
      if (e.altKey && this.point(e, wx, wy)) return;
      if (this.mode.kind !== 'normal') return this.aim(wx, wy, e.shiftKey, false);
      this.boxStart = { x: e.clientX, y: e.clientY };
      this.box = null;
    } else if (e.button === 2) {
      if (this.cancel()) return;
      this.game.commandSmart(wx, wy, false, e.shiftKey);
    }
  }

  private onMouseUp(e: MouseEvent): void {
    this.mmDragging = false;
    if (e.button === 0 && this.pointing) {
      const { x, y } = this.pointing;
      this.pointing = null;
      this.game.signal(this.game.hud?.team.wheel.release() ?? 'auto', x, y);
      return;
    }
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
    this.pointing = null;
    this.game.hud?.team.wheel.cancel();
  }

  /** Alt and the left button: the start of a signal. False when nobody would see it. */
  private point(e: MouseEvent, x: number, y: number): boolean {
    if (!this.game.canSignal) return false;
    this.setMode({ kind: 'normal' });
    this.pointing = { x, y };
    this.game.hud?.team.wheel.press(e.clientX, e.clientY);
    return true;
  }

  // ------------------------------------------------------------------ orders that wait for a target

  setMode(m: Mode): void {
    this.chained = false;
    if (m.kind === 'normal' && this.mode.kind === 'normal') return;
    this.mode = m;
    this.canvas.style.cursor = m.kind === 'normal' ? 'default' : 'crosshair';
    this.game.hud?.onModeChange();
  }

  /** A left-click on the target. Holding Shift keeps the order ready for the next one. */
  private aim(x: number, y: number, shift: boolean, onMinimap: boolean): void {
    const { kind } = this.mode;
    if (!this.give(x, y, shift, onMinimap)) return;
    if (shift && !ONCE.has(kind)) this.chained = true;
    else this.setMode({ kind: 'normal' });
  }

  /** Gives the waiting order. False when it did not work here, so the player can try another spot. */
  private give(x: number, y: number, queue: boolean, onMinimap: boolean): boolean {
    const g = this.game;
    const m = this.mode;
    switch (m.kind) {
      case 'move':
        g.commandMove(x, y, queue);
        return true;
      case 'attack':
        if (onMinimap) g.commandAttackMove(x, y, queue);
        else g.commandAttackClick(x, y, queue);
        return true;
      case 'patrol':
        g.commandPatrol(x, y, queue);
        return true;
      case 'rally':
        g.commandRally(x, y, queue);
        return true;
      case 'load':
        return g.commandLoad(x, y);
      case 'build':
        return g.commandBuild(m.struct, x, y);
      case 'repair':
        return g.commandRepair(x, y);
      case 'nuke':
        return g.commandNuke(x, y);
      case 'signal':
        g.signal(m.signal, x, y);
        return true;
      default:
        return false;
    }
  }

  /** Right-click drops the waiting order. True when that is all it does: with Move and Rally it still goes there, as always. */
  private cancel(): boolean {
    const { kind } = this.mode;
    this.setMode({ kind: 'normal' });
    return kind !== 'normal' && kind !== 'move' && kind !== 'rally';
  }

  /** Shift was let go after planning several targets: the next click is a normal one again, not a new order. */
  private endChain(): void {
    if (this.chained) this.setMode({ kind: 'normal' });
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
      if (e.repeat) return;
      this.dropDrag();
      if (g.hud?.closeOverlays()) return;
      if (this.mode.kind !== 'normal' && !g.paused) this.setMode({ kind: 'normal' });
      else g.togglePause();
      return;
    }
    if (key === 'Alt' && g.playing) e.preventDefault(); // on Windows it would move the focus to the browser's menu
    if (e.altKey && e.code === 'KeyG' && g.playing && !g.hud?.screenOpen && g.canSignal) {
      // StarCraft II's key for a ping. By its place on the keyboard, because with Alt a Mac types another letter
      e.preventDefault();
      this.setMode({ kind: 'signal', signal: 'auto' });
      return;
    }
    if (!g.playing || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (g.hud?.screenOpen) {
      // the match is covered: only pausing and sound still work
      if (key === 'P' && g.paused && !g.hud.closeOverlays()) g.togglePause();
      if (actionFor('global', key) === 'mute') {
        g.audio?.toggleMute();
        g.hud.refreshMute();
      }
      return;
    }
    const action = actionFor('global', key);
    switch (action) {
      case 'army':
      case 'bunkers':
      case 'builder':
      case 'upgrades':
      case 'howitzers':
        this.recall(action);
        return;
      case 'center':
        g.centerOnSelection();
        return;
      case 'board':
        // steps through the kinds of units in a mixed selection; otherwise shows or hides the scoreboard. Holding it always shows the scores
        if (g.nextSubgroup()) g.hud?.board.peek(true);
        else g.hud?.board.toggle();
        return;
      case 'mute':
        g.audio?.toggleMute();
        g.hud?.refreshMute();
        return;
      case undefined:
        // everything else belongs to the command card. P also pauses when no button uses it, like Esc
        if (!g.hud?.handleCardKey(key) && key === 'P') g.togglePause();
    }
  }

  /** A group's key or tab: selects the group. Twice in a row also shows where it is. */
  recall(id: string): void {
    const g = this.game;
    const now = performance.now();
    const again = this.lastGroup.id === id && now - this.lastGroup.at < DOUBLE_TAP;
    this.lastGroup = { id, at: now };
    if (id === 'upgrades') g.hud?.toggleUpgrades();
    else {
      SELECT[id](g);
      if (again) g.centerOnSelection();
    }
    g.hud?.pressTab(id);
  }

  update(dt: number): void {
    if (!this.game.playing) return;
    if (!NEEDS[this.mode.kind](this.game)) this.setMode({ kind: 'normal' });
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
