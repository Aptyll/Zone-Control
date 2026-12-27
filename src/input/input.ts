import { CONTROLS, TIPS, type StructType } from '../config';
import type { Game } from '../game';
import type { OrderKind } from '../render/feedback';
import { isFullscreen } from '../settings/fullscreen';
import { OWN_GROUPS, SPOTS, actionFor, keyFor, keyName } from '../settings/keys';
import { cameraSpeed, edgeScroll, zoomSpeed } from '../settings/list';
import { uiScale } from '../settings/uiScale';
import type { SignalKind } from '../sim/entities';
import { SIGNAL_STYLE } from '../team/draw';
import { arrowChoice } from '../ui/choice';
import { markRead, timesRead } from '../ui/learned';
import { pointer, showPointer, type Way } from '../ui/pointer';
import { guardMatch, onBrowserMenu, onlyOurs } from './browser';
import { inBox, targetAt, type Box } from './pick';
import { wheelNotches } from './wheel';

/** Where Esc is ours in fullscreen, holding it leaves fullscreen. That takes less than this many milliseconds. */
const ESC_HOLD = 3000;

/** What a left-click does. Anything but `normal` is an order that waits for its target. */
export type Mode =
  | { kind: 'normal' }
  | { kind: 'move' | 'attack' | 'patrol' | 'rally' | 'load' | 'repair' | 'nuke' }
  | { kind: 'build'; struct: StructType }
  /** Points the partner at a spot. `auto` goes by what is there. */
  | { kind: 'signal'; signal: SignalKind | 'auto' };

/** Whose bunkers an order is for that waits for its target. */
export function aimsAt(m: Mode): 'foes' | 'friends' | null {
  const kind = m.kind === 'signal' ? m.signal : m.kind;
  return kind === 'attack' ? 'foes' : kind === 'defend' ? 'friends' : null;
}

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
  nuke: (g) => g.selectionHasBuilder() && g.commanded.some((p) => g.world.players[p].nukes > 0),
  signal: (g) => g.canSignal,
};

/** Keys that open and close the menu like Esc, when no button uses them. F10 and Pause are StarCraft II's. */
const OPENS_MENU = new Set(['P', 'F10', 'Pause']);
/** Orders that can be aimed on the minimap. With the others a click there still moves the camera. */
const ON_MINIMAP = new Set<Mode['kind']>(['move', 'attack', 'patrol', 'rally', 'nuke', 'signal']);

/** Orders that end after one click, even with Shift. */
const ONCE = new Set<Mode['kind']>(['nuke', 'signal']);

/** Which end of the window a mouse position touches: -1, 0 or 1. */
const side = (at: number, size: number, zone: number): -1 | 0 | 1 => (at <= zone ? -1 : at >= size - zone ? 1 : 0);

/** The groups that fill themselves, and the player's own. Each says whether it selected somebody. */
const SELECT: Record<string, (g: Game) => boolean> = {
  army: (g) => g.selectArmy(),
  bunkers: (g) => g.selectBunkers(),
  builder: (g) => g.selectBuilders(),
  upgrades: (g) => (g.hud?.toggleUpgrades(), false),
  howitzers: (g) => g.selectHowitzers(),
  ...Object.fromEntries(OWN_GROUPS.map((id) => [id, (g: Game) => g.selectOwn(id)])),
};
const isOwn = (id: string): boolean => (OWN_GROUPS as readonly string[]).includes(id);
const isSpot = (id: string): boolean => (SPOTS as readonly string[]).includes(id);

export class Input {
  private game: Game;
  private canvas: HTMLCanvasElement;
  private mm: HTMLCanvasElement;
  mouseX = -1;
  mouseY = -1;
  mouseInside = false;
  /** Shift is down: new orders wait their turn, and the plans of whoever is selected are drawn. */
  shift = false;
  /** The keys that are down: where they are on the keyboard, and their names. A name alone changes when Shift goes down after it. */
  private keys = new Map<string, string>();
  private mmDragging = false;
  /** Last mouse position while the middle button pulls the ground along, or null. */
  private grab: { x: number; y: number } | null = null;
  /** Where the mouse sends the camera from an edge of the window. */
  private way: Way = '0 0';
  /** The mouse left the window through an edge: the camera rolls on that way for a moment. */
  private coast = { dx: 0, dy: 0, left: 0 };
  /**
   * The left button is down on the board. The place is on the ground, so the box keeps its corner there when the camera
   * moves. `hit`: the press has already selected something.
   */
  private press: { x: number; y: number; sx: number; sy: number; hit: boolean; dragged: boolean } | null = null;
  /** The mouse is over the board, not over the console or outside the window. */
  overBoard = false;
  private cursor = '';
  mode: Mode = { kind: 'normal' };
  /** Shift has kept the current order going for another target. */
  private chained = false;
  /** The last key that shows where something is, and how often in a row it was pressed. */
  private tapped = { id: '', at: -Infinity, times: 0 };
  /** Where Alt and the left button were pressed: a signal that waits for the button to be let go. */
  private pointing: { x: number; y: number } | null = null;
  private escapedAt = -Infinity;

  constructor(game: Game, canvas: HTMLCanvasElement, minimap: HTMLCanvasElement) {
    this.game = game;
    this.canvas = canvas;
    this.mm = minimap;
    guardMatch(game);
    onBrowserMenu(() => {
      if (!game.playing || game.hud?.screenOpen || timesRead('browserMenu') >= TIPS.reads) return;
      markRead('browserMenu');
      game.hud?.answer('{Shift} + right-click belongs to Firefox. Press {move}, then {Shift} + click instead', 'info');
    });
    for (const type of ['keydown', 'keyup', 'mousemove', 'mousedown'] as const) {
      window.addEventListener(type, (e) => this.setShift(e.shiftKey && !inTextField(e)), true); // before anybody asks for it
    }
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.key === 'Meta') this.keys.clear(); // a Mac does not tell which other keys are let go while Cmd is down
      if (e.key === 'Alt' && this.game.playing) e.preventDefault(); // on Windows it would move the focus to the browser's menu
      if (e.key === 'Shift') this.endChain();
      if (actionFor('global', keyName(e)) === 'board') this.game.hud?.board.peek(false);
    });
    window.addEventListener('blur', () => {
      this.setShift(false);
      this.keys.clear();
      this.endChain();
      this.dropDrag();
      this.game.hud?.board.peek(false);
    });
    // some browsers keep Esc for themselves in fullscreen, so leaving fullscreen counts as pressing it
    document.addEventListener('fullscreenchange', () => {
      const pressed = performance.now() - this.escapedAt < ESC_HOLD;
      if (!isFullscreen() && !pressed && this.game.playing && !this.game.hud?.screenOpen) this.escape();
    });
    window.addEventListener('mousemove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseInside = true;
      this.overBoard = e.target === canvas;
      if (!(e.buttons & 1)) this.dropDrag(); // the button was released where we could not see it
      if (this.pointing) this.game.hud?.team.wheel.move(e.clientX, e.clientY);
      if (this.grab) this.pull(e);
      if (this.mmDragging) this.minimapJump(e);
      const { press } = this;
      if (press && Math.max(Math.abs(e.clientX - press.sx), Math.abs(e.clientY - press.sy)) > CONTROLS.dragStart) press.dragged = true;
    });
    document.documentElement.addEventListener('mouseleave', (e) => { // Firefox and Safari do not tell the document itself
      this.mouseInside = this.overBoard = false;
      const { cam } = this.game;
      const zone = CONTROLS.edge.window;
      this.coast = { dx: side(e.clientX, cam.w, zone), dy: side(e.clientY, cam.h, zone), left: CONTROLS.edge.coast };
    });
    window.addEventListener('mouseup', (e) => this.onMouseUp(e));
    window.addEventListener('contextmenu', (e) => {
      if (!inTextField(e)) e.preventDefault(); // people paste a match code with it
    });
    canvas.addEventListener('mousedown', (e) => this.onCanvasDown(e));
    window.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    minimap.parentElement!.addEventListener('mousedown', (e) => this.onMinimapDown(e)); // with its black edge, which is where the screen ends
  }

  private setShift(on: boolean): void {
    if (this.shift === on) return;
    this.shift = on;
    this.game.hud?.redraw(); // a button may do something else with it
  }

  // ------------------------------------------------------------------ minimap

  private minimapWorld(e: MouseEvent): [number, number] {
    const rect = this.mm.getBoundingClientRect();
    const k = this.game.minimap.size / rect.width; // the HUD can be scaled
    return this.game.minimap.toWorld((e.clientX - rect.left) * k, (e.clientY - rect.top) * k);
  }

  private minimapJump(e: MouseEvent): void {
    this.game.cam.look(...this.minimapWorld(e));
  }

  private onMinimapDown(e: MouseEvent): void {
    e.preventDefault();
    if (!this.game.playing) return;
    const [wx, wy] = this.minimapWorld(e);
    if (e.button === 0) {
      if (e.altKey && this.point(e, wx, wy)) return;
      if (!ON_MINIMAP.has(this.mode.kind)) {
        this.mmDragging = true;
        return this.minimapJump(e);
      }
      this.aim(wx, wy, e.shiftKey, true);
    } else if (e.button === 2) {
      if (this.cancel()) return;
      this.game.commandSmart(wx, wy, true, e.shiftKey);
    }
    this.game.effects.givenOnMinimap();
  }

  // ------------------------------------------------------------------ canvas mouse

  private onCanvasDown(e: MouseEvent): void {
    e.preventDefault();
    if (!this.game.playing) return;
    const wx = this.game.cam.wx(e.clientX);
    const wy = this.game.cam.wy(e.clientY);
    if (e.button === 0) {
      const far = this.game.signals.edgeAt(e.clientX, e.clientY, SIGNAL_STYLE.clickReach * uiScale());
      if (far) return this.game.cam.look(far.x, far.y);
      if (e.altKey && this.point(e, wx, wy)) return;
      if (this.mode.kind !== 'normal') return this.aim(wx, wy, e.shiftKey, false);
      // a click selects at once. With Shift it may be the start of a box that adds more, so that waits for the release
      const wide = isWide(e);
      const hit = !e.shiftKey && this.game.selectAt(wx, wy, false, wide);
      if (!hit && !e.shiftKey) this.game.lookAt(wx, wy);
      this.press = hit && wide ? null : { x: wx, y: wy, sx: e.clientX, sy: e.clientY, hit, dragged: false };
    } else if (e.button === 2) {
      if (this.cancel()) return;
      this.game.commandSmart(wx, wy, false, e.shiftKey);
    } else if (e.button === 1) {
      this.grab = { x: e.clientX, y: e.clientY };
    }
  }

  /** The middle button holds on to the ground: what is under the mouse stays under it. */
  private pull(e: MouseEvent): void {
    const { cam } = this.game;
    if (e.buttons & 4) {
      cam.x -= (e.clientX - this.grab!.x) / cam.zoom;
      cam.y -= (e.clientY - this.grab!.y) / (cam.zoom * cam.ky);
      cam.clamp();
      this.grab = { x: e.clientX, y: e.clientY };
    } else this.grab = null;
  }

  /** The wheel zooms wherever the mouse is, except over menus and lists, which it scrolls. */
  private onWheel(e: WheelEvent): void {
    const g = this.game;
    if (!g.playing || g.hud?.screenOpen || g.hud?.settings.isOpen || (e.target as Element).closest?.('.chat-log')) return;
    e.preventDefault(); // also stops Ctrl and a pinch from enlarging the whole page
    const { cam } = g;
    const over = e.target === this.canvas;
    this.zoomBy(wheelNotches(e), over ? e.clientX : cam.w / 2, over ? e.clientY : (cam.h - cam.covered) / 2);
  }

  private zoomBy(notches: number, sx: number, sy: number): void {
    this.game.cam.zoomSmoothly(CONTROLS.zoom.step ** (notches * zoomSpeed.value), sx, sy);
  }

  private onMouseUp(e: MouseEvent): void {
    this.mmDragging = false;
    if (e.button === 0 && this.pointing) {
      const { x, y } = this.pointing;
      this.pointing = null;
      this.game.signal(this.game.hud?.team.wheel.release() ?? 'auto', x, y);
      return;
    }
    if (e.button === 1) this.grab = null;
    if (e.button !== 0 || !this.press) return;
    const g = this.game;
    const { x, y, hit, dragged } = this.press;
    if (dragged) g.selectBox(this.ground(), e.shiftKey);
    else if (!hit && !(e.shiftKey && g.selectAt(x, y, true, isWide(e), e.detail >= 2))) g.action('emptyClick');
    this.press = null;
  }

  private dropDrag(): void {
    this.mmDragging = false;
    this.press = null;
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

  /** The selection box in screen pixels, or null. */
  get box(): Box | null {
    const { cam } = this.game;
    return this.press?.dragged ? { x0: cam.sx(this.press.x), y0: cam.sy(this.press.y), x1: this.mouseX, y1: this.mouseY } : null;
  }

  /** The same box on the ground. */
  private ground(): Box {
    const { x, y } = this.press!;
    const [mx, my] = this.mouseWorld();
    return { x0: Math.min(x, mx), y0: Math.min(y, my), x1: Math.max(x, mx), y1: Math.max(y, my) };
  }

  // ------------------------------------------------------------------ orders that wait for a target

  /** Waits for a click on the spot of this signal, or no longer. */
  toggleSignal(signal: SignalKind): void {
    this.setMode(this.mode.kind === 'signal' && this.mode.signal === signal ? { kind: 'normal' } : { kind: 'signal', signal });
  }

  setMode(m: Mode): void {
    this.chained = false;
    if (m.kind === 'normal' && this.mode.kind === 'normal') return;
    this.mode = m;
    this.game.hud?.onModeChange();
  }

  /** Every frame, because soldiers walk under a mouse that rests: marks what the next click would hit. */
  private mark(): void {
    const g = this.game;
    const { units, structs } = g.pointed;
    if (this.box) {
      const things = inBox(g, this.ground());
      for (const id of things.units) units.add(id);
      for (const id of things.structs) structs.add(id);
    } else if (this.overBoard && !this.grab) {
      const thing = targetAt(g, ...this.mouseWorld(), this.mode.kind);
      if (thing) {
        ('look' in thing ? structs : units).add(thing.id);
        if (!g.world.allied(thing.owner, g.human)) g.pointed.kind = 'attack';
      }
    }
    this.showCursor();
  }

  /** The mouse shows what a click does: a crosshair attacks, arrowheads send someone there. At an edge it points where the camera goes. */
  private showCursor(): void {
    const { kind } = this.mode;
    const attack = kind === 'attack' || kind === 'nuke' || (kind === 'normal' && this.game.pointed.kind === 'attack' && this.game.selectionHasArmy());
    const order: OrderKind | '' = this.grab ? '' : attack ? 'attack' : kind === 'normal' ? '' : 'go';
    showPointer(this.grab ? 'pull' : this.way === '0 0' ? 'arrow' : this.way);
    const key = `${order} ${ON_MINIMAP.has(kind)}`;
    if (key === this.cursor) return;
    this.cursor = key;
    const css = order && pointer(order);
    this.canvas.style.cursor = css;
    this.mm.style.cursor = ON_MINIMAP.has(kind) ? css : '';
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
        g.commandRally(x, y, onMinimap, queue);
        return true;
      case 'load':
        return g.commandLoad(x, y);
      case 'build':
        return g.commandBuild(m.struct, x, y, queue);
      case 'repair':
        return g.commandRepair(x, y, queue);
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
    this.keys.set(e.code, key);
    const g = this.game;
    const inMatch = g.playing && !g.hud?.screenOpen;
    // in the menus the keys move between the buttons and press them; in a match they must not even press the last button clicked again
    if (inMatch && onlyOurs(e, key)) e.preventDefault();
    if (key === 'Escape') {
      if (!e.repeat) this.escape();
      return;
    }
    if (!inMatch && (arrowChoice(e) || (key === 'Enter' && !e.repeat && g.hud?.confirm()))) return e.preventDefault();
    if (e.altKey && e.code === 'KeyG' && inMatch && g.canSignal) {
      // StarCraft II's key for a ping. By its place on the keyboard, because with Alt a Mac types another letter
      this.setMode({ kind: 'signal', signal: 'auto' });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === 'F' && inMatch) {
      if (!e.repeat) this.find(e); // StarCraft II's key for it
      return;
    }
    const action = actionFor('global', key);
    if (!g.playing && !e.repeat && action === 'mute') g.audio?.toggleMute(); // there is music in the main menu too
    const group = !!action && action in SELECT;
    const spot = !!action && isSpot(action);
    if (!g.playing || e.repeat || e.altKey || ((e.ctrlKey || e.metaKey) && !group && !spot)) return;
    if (g.hud?.screenOpen) {
      // the match is covered: only leaving the menu and sound still work
      if (OPENS_MENU.has(key)) {
        e.preventDefault(); // F10 is the browser's own menu too
        g.hud.closeOverlays();
      }
      if (action === 'mute') g.hud.toggleMute();
      return;
    }
    if (spot) return this.spot(action, e);
    if (g.replay && action !== 'mute' && !OPENS_MENU.has(key)) {
      if (action === 'center') g.hud?.replay.toggle(); // there is nobody to command, so the other keys do nothing
      return;
    }
    if (group) return this.group(action, e);
    switch (action) {
      case 'center':
        if (!g.hud?.answerCall()) g.centerOnSelection(this.taps(action, CONTROLS.stepOn, e));
        return;
      case 'bases':
        g.showBunkers(this.taps(action, CONTROLS.stepOn, e));
        return;
      case 'board':
        // steps through the kinds of units in a mixed selection; otherwise shows or hides the scoreboard. Holding it always shows the scores
        if (g.nextSubgroup(e.shiftKey)) g.hud?.board.peek(true);
        else g.hud?.board.toggle();
        return;
      case 'mute':
        g.hud?.toggleMute();
        return;
      case undefined:
        // everything else belongs to the command card
        if (!g.hud?.handleCardKey(key) && OPENS_MENU.has(key)) g.togglePause();
    }
  }

  /** Closes or cancels the topmost thing. Only when there is none does it open the menu. */
  private escape(): void {
    const g = this.game;
    this.escapedAt = performance.now();
    this.dropDrag();
    if (g.hud?.closeOverlays()) return;
    if (this.mode.kind !== 'normal') this.setMode({ kind: 'normal' });
    else if (g.looked) g.looked = null;
    else if (g.playing) g.togglePause();
    else if (g.hud?.menu.isOpen) g.hud.settings.open(); // the first page of the main menu: there is nothing to go back to
  }

  /**
   * A group's key or tab. It selects the group; twice in a row also shows where most of it is, and once more the next
   * place. Ctrl puts the selection into one of the player's own groups, Shift adds it.
   */
  group(id: string, e: KeyboardEvent | MouseEvent): void {
    const g = this.game;
    const make = e.ctrlKey || e.metaKey;
    if (isOwn(id) && (make || e.shiftKey)) return g.keepAs(id, !make);
    if (make) {
      g.hud?.answer(`The groups on {army} to {howitzers} fill themselves. {Ctrl} + {${OWN_GROUPS[0]}} makes a group of your own`, 'info');
      return;
    }
    const times = this.taps(id, CONTROLS.doubleTap, e);
    if (SELECT[id](g) && times) g.centerOnSelection(times - 1);
    g.hud?.pressTab(id);
  }

  /** Shows whoever the console shows, whatever else happens. Once more right after that goes on to their next place. */
  find(e: Event): void {
    const { looked, cam } = this.game;
    if (looked) cam.look(looked.x, looked.y);
    else this.game.centerOnSelection(this.taps('find', CONTROLS.stepOn, e));
  }

  /** One of the camera's own keys. With Ctrl it keeps the place the player sees. Shift does too: a Mac wants Ctrl and the F keys for itself. */
  private spot(id: string, e: KeyboardEvent): void {
    const { cam, spots, hud } = this.game;
    const spot = spots.get(id);
    if (e.ctrlKey || e.metaKey || e.shiftKey) {
      spots.set(id, cam.middle());
      hud?.answer(`{${id}} brings you back to this place`, 'info');
    } else if (spot) cam.look(spot.x, spot.y);
    else hud?.answer(`No place on {${id}} yet. {Ctrl} + {${id}} keeps the one you see`, 'info');
  }

  /**
   * How often this was already pressed right before, with at most this many seconds in between. The event knows when that
   * really was: on a slow computer the second press may only be heard of a few frames later.
   */
  private taps(id: string, within: number, e: Event): number {
    const { tapped } = this;
    const again = tapped.id === id && e.timeStamp - tapped.at < within * 1000;
    this.tapped = { id, at: e.timeStamp, times: again ? tapped.times + 1 : 0 };
    return this.tapped.times;
  }

  update(dt: number): void {
    const { pointed } = this.game;
    pointed.units.clear();
    pointed.structs.clear();
    pointed.kind = 'go';
    this.way = '0 0';
    if (!this.game.playing || this.game.hud?.screenOpen) return this.showCursor();
    if (!NEEDS[this.mode.kind](this.game)) this.setMode({ kind: 'normal' });
    const { cam } = this.game;
    const down = [...this.keys.values()];
    const held = (id: string): number => (down.includes(keyFor(id)) ? 1 : 0);
    const [ex, ey] = this.edgePull(dt);
    if (this.mouseInside) this.way = `${ex} ${ey}` as Way;
    const dx = held('right') - held('left') || ex;
    const dy = held('down') - held('up') || ey;
    if (dx || dy) {
      const step = (CONTROLS.pan * cam.w * cameraSpeed.value * dt) / cam.zoom;
      cam.x += dx * step;
      cam.y += dy * step;
      cam.clamp();
    }
    const zoom = held('zoomIn') - held('zoomOut');
    if (zoom) this.zoomBy(zoom * CONTROLS.zoom.keys * dt, cam.w / 2, (cam.h - cam.covered) / 2);
    cam.update(dt);
    this.mark();
  }

  /** Where the mouse pushes the camera from the edges of the window. */
  private edgePull(dt: number): [number, number] {
    const g = this.game;
    if (!edgeScroll.value || this.mmDragging || this.press || this.grab || g.hud?.screenOpen || g.intro?.on || !document.hasFocus()) return [0, 0];
    const { window: zone, fullscreen, fade } = CONTROLS.edge;
    if (!this.mouseInside) {
      const { coast } = this;
      coast.left = Math.max(0, coast.left - dt);
      const k = Math.min(1, coast.left / fade);
      return [coast.dx * k, coast.dy * k];
    }
    // in fullscreen the mouse stops at the edge, so the very edge is enough and nothing scrolls by accident. Nor does it over the buttons that stand there
    const z = !this.overBoard || (window.innerWidth >= screen.width && window.innerHeight >= screen.height) ? fullscreen : zone;
    return [side(this.mouseX, g.cam.w, z), side(this.mouseY, g.cam.h, z)];
  }

  /** Where the mouse is in the window: -1 to 1 from left to right and from top to bottom, 0 as long as it has not moved. */
  get pointed(): [number, number] {
    const { cam } = this.game;
    return this.mouseInside ? [(this.mouseX / cam.w) * 2 - 1, (this.mouseY / cam.h) * 2 - 1] : [0, 0];
  }

  /** World position under the mouse. */
  mouseWorld(): [number, number] {
    return [this.game.cam.wx(this.mouseX), this.game.cam.wy(this.mouseY)];
  }
}

/** Double-click and Ctrl (Cmd on a Mac) mean everything of that kind in view. */
const isWide = (e: MouseEvent): boolean => e.detail >= 2 || e.ctrlKey || e.metaKey;
const inTextField = (e: Event): boolean => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
