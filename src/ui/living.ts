import { quality } from '../render/quality';
import { screenShake } from '../settings/list';
import { type Decal, isFilled, sheet } from './portraits';
import { Scars } from './scars';

/**
 * The soldiers in the unit display breathe, look around now and then, and look where they are sent. Every picture has a
 * map of how far each spot moves when the head turns (made by art/forge/units/turn.py), and a small shader bends the
 * picture by it, so it stays exactly as sharp and as well lit as it was rendered.
 */
export const LIVE = {
  /** Degrees to each side and up or down that a head turns at most. */
  yaw: 7,
  pitch: 2.5,
  /** How quickly it gets there. */
  quick: 11,
  /** Seconds between two looks around, no matter how many soldiers are shown, and how long one lasts. */
  pause: [3, 8],
  look: [1.2, 2.8],
  /** Seconds a soldier keeps looking to where they were sent, and how far away in windows that has to be for a full turn. */
  order: 1.8,
  far: 0.3,
  /** Seconds of one breath, and how far it lifts the shoulders, in shares of the picture. */
  breath: 3.8,
  rise: 0.006,
  /** How far down in a picture everything moves with the breath, as a share of it. */
  neck: 0.55,
  /** Spots have to move by this many pixels before it is worth drawing again. */
  step: 0.12,
} as const;

/** What the brightness in a map stands for: heights of the picture in front of the neck. The same numbers are in turn.py. */
const MAP = { from: -0.15, range: 0.5 } as const;

type Random = () => number;
const between = ([from, to]: readonly [number, number], share: number) => from + (to - from) * share;

/** Where one soldier looks, in degrees from the way they stand. */
export class Gaze {
  yaw = 0;
  pitch = 0;
  private to = { yaw: 0, pitch: 0 };
  private speed = { yaw: 0, pitch: 0 };
  /** Seconds until they look to the front again. */
  private left = 0;

  /** Whether they look away. */
  get busy(): boolean {
    return this.left > 0;
  }

  /** Looks to one side for a while: 1 is as far to the right or down as a head turns. */
  look(right: number, down: number, seconds: number): void {
    const part = (v: number) => Math.max(-1, Math.min(1, v));
    this.to = { yaw: part(right) * LIVE.yaw, pitch: part(down) * LIVE.pitch };
    this.left = seconds;
  }

  step(dt: number): void {
    if (this.busy && (this.left -= dt) <= 0) this.to = { yaw: 0, pitch: 0 };
    for (const axis of ['yaw', 'pitch'] as const) {
      // a spring that arrives without swinging past, in small steps so that it does not depend on the frame rate
      for (let rest = dt; rest > 0; rest -= 1 / 120) {
        const t = Math.min(rest, 1 / 120);
        this.speed[axis] += ((this.to[axis] - this[axis]) * LIVE.quick - 2 * this.speed[axis]) * LIVE.quick * t;
        this[axis] += this.speed[axis] * t;
      }
    }
  }
}

/** Several soldiers on guard: now and then one of them looks around, never two at once. */
export class Guard {
  private pause: number;

  constructor(private random: Random = Math.random) {
    this.pause = between(LIVE.pause, random());
  }

  step(dt: number, gazes: readonly Gaze[]): void {
    for (const g of gazes) g.step(dt);
    if (!gazes.length || gazes.some((g) => g.busy)) return;
    this.pause -= dt;
    if (this.pause > 0) return;
    const { random } = this;
    this.pause = between(LIVE.pause, random());
    const side = random() < 0.5 ? -1 : 1;
    gazes[Math.floor(random() * gazes.length)].look(side * between([0.55, 1], random()), between([-0.6, 1], random()), between(LIVE.look, random()));
  }
}

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D look, turn;
uniform vec2 head, size;
uniform float breath;
out vec4 color;

// as sharp between two pixels as on one
vec4 weights(float t) { return vec4(((-.5 * t + 1.) * t - .5) * t, (1.5 * t - 2.5) * t * t + 1., ((-1.5 * t + 2.) * t + .5) * t, (.5 * t - .5) * t * t); }
vec4 at(vec2 p) {
  p -= .5;
  ivec2 first = ivec2(floor(p)) - 1, last = textureSize(look, 0) - 1;
  vec4 x = weights(fract(p.x)), y = weights(fract(p.y)), sum = vec4(0);
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) sum += texelFetch(look, clamp(first + ivec2(i, j), ivec2(0), last), 0) * x[i] * y[j];
  return sum;
}

void main() {
  // everything counts in heights of the picture
  vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size.y;
  p.y += breath * smoothstep(0., 1., (1. - p.y) / ${(1 - LIVE.neck).toFixed(3)});
  vec2 from = p;
  for (int i = 0; i < 6; i++) from = p - head * (texture(turn, from * size.y / size).r * ${MAP.range.toFixed(3)} + ${MAP.from.toFixed(3)});
  color = clamp(at(from * size.y), 0., 1.);
  color.rgb = min(color.rgb, color.a);
}`;

/** Bends pictures. */
class Bender {
  private canvas = new OffscreenCanvas(1, 1);
  private gl: WebGL2RenderingContext;
  private at: Record<'look' | 'turn' | 'head' | 'breath' | 'size', WebGLUniformLocation | null>;
  private textures = new Map<TexImageSource, WebGLTexture>();

  constructor() {
    const gl = this.canvas.getContext('webgl2', { depth: false, antialias: false });
    if (!gl) throw new Error('no WebGL2 for the portraits');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`portraits: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    const find = (name: string) => gl.getUniformLocation(program, name);
    this.at = { look: find('look'), turn: find('turn'), head: find('head'), breath: find('breath'), size: find('size') };
    gl.uniform1i(this.at.look, 0);
    gl.uniform1i(this.at.turn, 1);
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  private texture(from: TexImageSource): WebGLTexture {
    const { gl } = this;
    let t = this.textures.get(from);
    if (!t) {
      t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
      for (const [what, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, what, value);
      this.textures.set(from, t);
    }
    return t;
  }

  /** Lets go of what the graphics card holds for this picture. */
  forget(picture: TexImageSource): void {
    this.gl.deleteTexture(this.textures.get(picture) ?? null);
    this.textures.delete(picture);
  }

  draw(look: HTMLCanvasElement, turn: HTMLImageElement, yaw: number, pitch: number, breath: number): ImageBitmap {
    const { gl, canvas } = this;
    const { width, height } = look;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    for (const [unit, picture] of [look, turn].entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, this.texture(picture));
    }
    gl.uniform2f(this.at.head, (yaw * Math.PI) / 180, (pitch * Math.PI) / 180);
    gl.uniform1f(this.at.breath, breath);
    gl.uniform2f(this.at.size, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas.transferToImageBitmap();
  }
}

/** One for all of them, because every one of these costs the graphics card a context of its own. `null` once it turned out that there can be none. */
let bender: Bender | null | undefined;

interface Alive {
  still: HTMLCanvasElement;
  /** Null until it has arrived. */
  turn: HTMLImageElement | null;
  gaze: Gaze;
  /** Takes the place of the still picture once it was drawn. */
  moving: HTMLCanvasElement;
  out: ImageBitmapRenderingContext;
  /** What was drawn last. */
  drawn: { yaw: number; pitch: number; breath: number } | null;
  /** The still picture was painted again since then. */
  stale: boolean;
  /** So that not everybody breathes at once. */
  late: number;
}

export class Living {
  private alive = new Map<number, Alive>();
  /** Goes on when the panel is built again, so nobody's head jumps back. */
  private gazes = new Map<number, Gaze>();
  private guard = new Guard();
  private clock = 0;
  private scars = new Scars((who) => this.repainted(who));

  /** `fast`: whether a graphics card draws the match. */
  constructor(private fast: () => boolean) {}

  /** The panel was built again: nobody is in it yet. */
  clear(): void {
    for (const a of this.alive.values()) bender?.forget(a.still);
    this.alive.clear();
    this.scars.clear();
  }

  /**
   * `still`: the picture of somebody or of a building, already in the page. `map`: the file with its map, or null for what
   * has no head. `scars`: the file with the marks of a battle, and how `clear` they are. `who`: they go on where they were
   * when they are shown again.
   */
  add(who: number, still: HTMLCanvasElement, map: string | null, scars: string, clear = 1): void {
    this.scars.add(who, still, scars, clear);
    if (!map) return;
    const moving = document.createElement('canvas');
    const out = moving.getContext('bitmaprenderer');
    if (!out) return;
    const gaze = this.gazes.get(who) ?? new Gaze();
    this.gazes.set(who, gaze);
    moving.width = still.width;
    moving.height = still.height;
    moving.style.cssText = still.style.cssText;
    const a: Alive = { still, turn: null, gaze, moving, out, drawn: null, stale: false, late: who * 1.3 };
    this.alive.set(who, a);
    sheet(map).then((turn) => (a.turn = turn), () => {});
  }

  /** Somebody was sent to a place: it is this far to the right of them and down, in windows. */
  order(who: number, right: number, down: number): void {
    this.gazes.get(who)?.look(right / LIVE.far, down / LIVE.far, LIVE.order);
  }

  /** Those in this picture have this share of their health left, on average, and are this `worn` by the match (wear.ts). They look like it. */
  hurt(who: number, health: number, worn = 0): void {
    this.scars.set(who, health, worn);
  }

  /** This is what they have painted on their armor. */
  decorate(who: number, decal: Decal | null): void {
    this.scars.decorate(who, decal);
  }

  private repainted(who: number): void {
    const a = this.alive.get(who);
    if (!a) return;
    bender?.forget(a.still);
    a.stale = true;
  }

  /** Whether they may move: only where a graphics card draws the match, or it would cost more than it gives. */
  private get may(): boolean {
    return bender !== null && this.fast() && screenShake.value && quality.look.portraits;
  }

  /** Builds what draws them, which takes a moment. Otherwise that happens when somebody is selected for the first time. */
  prepare(): void {
    if (!this.may || bender) return;
    try {
      bender = new Bender();
    } catch (err) {
      console.warn('Portraits stay still:', err);
      bender = null;
    }
  }

  /** Call every frame. */
  frame(dt: number): void {
    this.scars.step(dt);
    if (!this.alive.size) return;
    this.prepare();
    if (bender?.lost) bender = null;
    if (!this.may || !bender) return this.rest();
    this.clock += dt;
    this.guard.step(dt, [...this.alive.values()].map((a) => a.gaze));
    for (const a of this.alive.values()) {
      const { gaze, turn } = a;
      if (!turn || !isFilled(a.still)) continue;
      const breath = (LIVE.rise * (1 - Math.cos(((this.clock + a.late) * 2 * Math.PI) / LIVE.breath))) / 2;
      const size = a.still.height;
      const moved = a.drawn && size * (Math.abs(breath - a.drawn.breath) + (Math.hypot(gaze.yaw - a.drawn.yaw, gaze.pitch - a.drawn.pitch) * Math.PI) / 180 / 3);
      if (moved !== null && moved < LIVE.step && !a.stale) continue;
      a.out.transferFromImageBitmap(bender.draw(a.still, turn, gaze.yaw, gaze.pitch, breath));
      if (!a.drawn) {
        a.still.after(a.moving);
        a.still.style.visibility = 'hidden';
      }
      a.drawn = { yaw: gaze.yaw, pitch: gaze.pitch, breath };
      a.stale = false;
    }
  }

  /** The still pictures again. */
  private rest(): void {
    for (const a of this.alive.values()) {
      if (!a.drawn) continue;
      a.moving.remove();
      a.still.style.visibility = '';
      a.drawn = null;
    }
  }
}
