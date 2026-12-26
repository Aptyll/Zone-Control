import {
  CanvasTexture, Color, DataTexture, FloatType, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, Mesh, MeshStandardMaterial, NearestFilter, PlaneGeometry, RGBAFormat, RedFormat, RepeatWrapping, Shape, ShapeGeometry, Vector2, Vector4,
} from 'three';
import { MAP, SIGHT_BLOCK, TILE } from '../../../config';
import { Rng } from '../../../sim/rng';
import { SYMBOLS, SYMBOL, symbolCanvas } from '../../symbols';
import type { Shot } from '../../camera';
import { toLamp } from './pieces';
import { ARENA } from './style';

const F = ARENA.floor;
const V = ARENA.vent;
const N = MAP.tiles;
const f = (v: number) => v.toFixed(4);

/** Behind each bay the corner of the board is cut off: this far out from the middle of the bay, as a share of half its width. */
const CUT = 1.54;
const SIDE = MAP.size / 2 + F.borderWidth;

/** The corners of the board with its border as steps from the middle, clockwise as seen from above. */
export const OUTLINE: ReadonlyArray<readonly [x: number, z: number]> = (() => {
  const side = SIDE;
  const cut = MAP.size - side - ((2 - CUT) * MAP.bayTiles * TILE) / 2;
  if (!MAP.bayTiles) return [[side, side], [-side, side], [-side, -side], [side, -side]];
  return [[side, cut], [cut, side], [-cut, side], [-side, cut], [-side, -cut], [-cut, -side], [cut, -side], [side, -cut]];
})();

/** All symbols side by side; the shape is in the alpha channel. */
export function symbolAtlas(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512 * SYMBOLS;
  c.height = 512;
  const g = c.getContext('2d')!;
  for (let k = 0; k < SYMBOLS; k++) g.drawImage(symbolCanvas(k, 512), k * 512, 0);
  const t = new CanvasTexture(c);
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  t.flipY = false;
  return t;
}

/** World units one copy of the grain covers. */
const GRAIN_SPAN = 32;

/** Fine scratches along x, as a brushed plate has them. Repeats without a seam, and its mipmaps let it fade out when zoomed out. */
function grainTexture(): DataTexture {
  const size = 512;
  const rng = new Rng(5);
  /** Smooth noise of `nx` by `ny` cells across the whole picture. */
  const layer = (nx: number, ny: number): ((x: number, y: number) => number) => {
    const at = Float32Array.from({ length: nx * ny }, () => rng.next() * 2 - 1);
    const ease = (t: number) => t * t * (3 - 2 * t);
    return (x, y) => {
      const u = (x / size) * nx, v = (y / size) * ny;
      const i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j);
      const k = (p: number, q: number) => at[(p % nx) + (q % ny) * nx];
      return (k(i, j) * (1 - a) + k(i + 1, j) * a) * (1 - b) + (k(i, j + 1) * (1 - a) + k(i + 1, j + 1) * a) * b;
    };
  };
  const fine = layer(22, 256), coarse = layer(8, 54);
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data[x + y * size] = 127.5 + 127.5 * (0.6 * fine(x, y) + 0.4 * coarse(x, y));
  const t = new DataTexture(data, size, size, RedFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapNearestFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * The board: every panel, seam, inlaid line, symbol, bay and the border, computed in one shader on
 * one quad from the same map constants the simulation uses. Lines are drawn by coverage, so one that
 * is thinner than a pixel dims instead of flickering while the camera moves.
 */
export class Floor {
  readonly mesh: Mesh;
  private held = new DataTexture(new Float32Array(N * N * 4), N, N, RGBAFormat, FloatType);
  private next = new Float32Array(N * N * 4);
  private px = { value: 0.1 };
  private fade = { value: new Vector4() };
  /** Color that the far end of the floor sinks into when it is seen from low down. */
  readonly haze = { value: new Color(ARENA.haze) };
  /** From above the floor goes on in black for as far as anybody looks. From low down it ends with the board, and what is around it begins, see backgrounds/. */
  private endless = new PlaneGeometry(MAP.size * 4, MAP.size * 4);
  private board = new ShapeGeometry(new Shape(OUTLINE.map(([x, z]) => new Vector2(x, -z))));
  private bayTeam: { value: Color[] };

  constructor(symbols: CanvasTexture, team: ReadonlyArray<readonly number[]>) {
    this.held.minFilter = this.held.magFilter = NearestFilter;
    this.held.needsUpdate = true;
    this.bayTeam = { value: team.map((c) => new Color(c[0], c[1], c[2])) };
    const uniforms = {
      uRing: { value: F.ring.map((c) => new Color(c)) },
      uLineLift: { value: [...F.lineLift] },
      uSymbolLift: { value: [...F.symbolLift] },
      uBorder: { value: new Color(F.border) },
      uBay: { value: new Color(F.bay) },
      uBayTeam: this.bayTeam,
      uHeld: { value: this.held },
      uSym: { value: symbols },
      uGrain: { value: grainTexture() },
      uPixel: this.px,
      uFade: this.fade,
      uHaze: this.haze,
      uSheen: { value: new Color(F.sheen.color).multiplyScalar(F.sheen.power) },
    };
    const mat = new MeshStandardMaterial({ roughness: 0.62, metalness: 0.0, envMapIntensity: 0.6 });
    mat.userData.flat = true; // see FlashLight.receive
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vBoard;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoard = (modelMatrix * vec4(position, 1.0)).xz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <map_fragment>', PAINT)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
        .replace('#include <opaque_fragment>', 'outgoingLight = mix((outgoingLight * gPool + uSheen * gSheen) * gKeep, uHaze, gHaze);\n// less than one step of the screen, so the fade into the dark has no bands\noutgoingLight = max(outgoingLight + (hash(gl_FragCoord.xy) - 0.5) * 0.0006, 0.0);\n#include <opaque_fragment>');
    };
    this.mesh = new Mesh(this.endless, mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(MAP.size / 2, 0, MAP.size / 2);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  setCorners(team: ReadonlyArray<readonly number[]>): void {
    team.forEach((c, i) => this.bayTeam.value[i].setRGB(c[0], c[1], c[2]));
  }

  begin(): void {
    this.next.fill(0);
  }

  /** Marks the tile under a bunker as held. If two players share a tile, the older bunker keeps the line. */
  hold(x: number, z: number, col: readonly number[], strength: number): void {
    const o = (Math.min(N - 1, Math.floor(z / TILE)) * N + Math.min(N - 1, Math.floor(x / TILE))) * 4;
    if (this.next[o + 3] > 0) return;
    this.next.set([col[0], col[1], col[2], strength], o);
  }

  end(worldPerPixel: number, shot: Shot | null): void {
    // from low down a pixel covers more floor the further away it is, so the shader has to find out itself
    this.px.value = shot ? 0 : worldPerPixel;
    if (shot) this.fade.value.set(shot.at[0], shot.at[2], ...shot.fade);
    else this.fade.value.set(0, 0, 0, 0);
    this.mesh.geometry = shot ? this.board : this.endless;
    const now = this.held.image.data as Float32Array;
    if (now.some((v, i) => v !== this.next[i])) {
      now.set(this.next);
      this.held.needsUpdate = true;
    }
  }
}

const HEAD = /* glsl */ `
  varying vec2 vBoard;
  uniform vec3 uRing[4];
  uniform float uLineLift[4];
  uniform float uSymbolLift[4];
  uniform vec3 uBorder;
  uniform vec3 uBay;
  uniform vec3 uBayTeam[4];
  uniform sampler2D uHeld;
  uniform sampler2D uSym;
  uniform sampler2D uGrain;
  uniform float uPixel; // world units a pixel covers, or 0 when that differs across the picture
  uniform vec4 uFade; // middle, and the distances where the floor starts to sink into the haze and is gone
  uniform vec3 uHaze;
  float gHaze;
  float uPx;
  const float T = ${f(TILE)};
  const float H = ${f(TILE / 2)};
  const float N = ${f(N)};
  const float LW = ${f(F.lineWidth)};
  uniform vec3 uSheen;
  vec3 gGlow;
  float gSheen; // light of the lamps mirrored in the floor
  float gPool;
  float gKeep; // 0 removes even the soft sheen, for seams and the empty space outside
  /** Coverage of a line of half width w at distance d. The filter is a little wider than a pixel to keep panning calm. */
  float ln(float d, float w) {
    float p = uPx * 1.3;
    return clamp((w - abs(d)) / p + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / p);
  }
  float rep(float x, float p) { return (fract(x / p + 0.5) - 0.5) * p; }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float sym(vec2 q, float k, float size) {
    vec2 t = q / size + 0.5;
    if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) return 0.0;
    float n = ${f(SYMBOLS)};
    return textureGrad(uSym, vec2((t.x + k) / n, t.y), vec2(uPx / size / n, 0.0), vec2(0.0, uPx / size)).a;
  }
  /** The lamps over the hall as the floor mirrors them at a spot: long soft bands. */
  float lamps(vec2 p) {
    float a = dot(p, vec2(0.83, 0.56)) / ${f(F.sheen.every)};
    return smoothstep(0.1, 1.0, 0.5 + 0.5 * cos((a + 0.06 * sin(p.y * 0.05 - p.x * 0.03)) * 6.2831853));
  }
  float hexEdge(vec2 p) {
    const vec2 r = vec2(1.0, 1.7320508);
    vec2 a = mod(p, r) - r * 0.5;
    vec2 b = mod(p - r * 0.5, r) - r * 0.5;
    vec2 g = abs(dot(a, a) < dot(b, b) ? a : b);
    return 0.5 - max(g.x, dot(g, r * 0.5));
  }
  /** The lines inlaid in a tile of ring r, and the thin frame every tile shares. q is measured from its middle. */
  float inlay(int r, vec2 q, vec2 ti) {
    float inner = H - max(abs(q.x), abs(q.y)) - T * 0.076;
    float rr = length(q);
    float pat;
    if (r == 0) {
      // square grid
      float s = (H - T * 0.076) * 0.4;
      pat = max(ln(rep(q.x + s * 0.5, s), LW), ln(rep(q.y + s * 0.5, s), LW));
    } else if (r == 1) {
      // swept lines that point at the middle of the board
      vec2 d = ti - (N - 1.0) * 0.5;
      vec2 v = abs(d.x) > abs(d.y) ? vec2(q.y, q.x * sign(d.x)) : vec2(q.x, q.y * sign(d.y));
      pat = ln(rep((v.y - abs(v.x) * 0.75) * 0.8, 2.3), LW);
    } else if (r == 2) {
      pat = ln(hexEdge(q / 4.6) * 4.6, LW);
    } else {
      // range circles and a cross
      pat = ln(rep(rr, 2.1), LW) * step(rr, H - T * 0.068);
      pat = max(pat, ln(min(abs(q.x), abs(q.y)), LW));
    }
    pat *= clamp(inner / uPx, 0.0, 1.0) * smoothstep(4.3, 5.0, rr);
    return max(pat, ln(inner, LW));
  }`;

const PAINT = /* glsl */ `
  gGlow = vec3(0.0);
  gKeep = 1.0;
  gSheen = 0.0;
  uPx = uPixel > 0.0 ? uPixel : sqrt(length(dFdx(vBoard)) * length(dFdy(vBoard)));
  vec2 P = vBoard;
  float far = distance(P, vec2(${f(MAP.size / 2)})) / ${f(F.pool.reach)};
  gPool = mix(${f(F.pool.edge)}, ${f(F.pool.middle)}, exp(-far * far));
  vec2 ti = floor(P / T);
  vec2 q = P - (ti + 0.5) * T;
  vec2 e = min(ti, N - 1.0 - ti);
  float ring = min(e.x, e.y);
  bool bay = ring >= 0.0 && max(e.x, e.y) < ${f(MAP.bayTiles)};
  vec3 c;
  if (ring >= 0.0 && !bay) {
    float edge = H - max(abs(q.x), abs(q.y));
    int r = int(min(ring, 3.0));
    c = uRing[r] * (1.0 + ${f(F.variation)} * (hash(ti) - 0.5));
    vec3 base = c;
    gPool *= 1.0 + ${f(F.fall)} * dot(q, vec2(${f(toLamp[0])}, ${f(toLamp[1])})) / H;
    const vec2 LIT = vec2(${f(-toLamp[0])}, ${f(-toLamp[1])}); // the way light falls across the floor
    // brushed grain, along x on one tile and along y on the next
    bool turn = mod(ti.x + ti.y, 2.0) > 0.5;
    // the jump at the border between two tiles picks a blurred copy, which the black seam covers
    float grain = texture(uGrain, (turn ? P.yx : P) / ${f(GRAIN_SPAN)}).r * 2.0 - 1.0;
    c *= 1.0 + ${f(F.grain)} * grain;
    vec2 tilt = vec2(hash(ti + 7.0), hash(ti + 19.0)) - 0.5;
    gSheen = lamps(P + tilt * ${f(F.sheen.tilt * 2)}) * (1.0 + grain * 0.35);
    // lines and symbol are cut into the tile: a smoother floor in the cut, and the shadow of its edge
    float pat = inlay(r, q, ti);
    float mark = sym(q, ring, ${f(F.symbolSize)});
    float under = 0.0;
    // too thin to see from far away
    if (uPx < ${f(F.cut.until)}) under = smoothstep(${f(F.cut.until)}, ${f(F.cut.until * 0.7)}, uPx) * max(inlay(r, q - LIT * ${f(F.cut.line * 1.6)}, ti) * (1.0 - pat), mark * (1.0 - sym(q - LIT * ${f(F.cut.symbol)}, ring, ${f(F.symbolSize)})));
    c += base * (pat * uLineLift[r] + mark * uSymbolLift[r]);
    c *= 1.0 - ${f(F.cut.dark)} * under;
    gSheen *= mix(1.0, ${f(F.sheen.inlay)}, max(pat, mark)) * (1.0 - 0.6 * under);
    // the slot under the mist, on the exact line that blocks sight
    vec2 vq = P - ${f(MAP.size / 2)};
    float vd = abs(max(abs(vq.x), abs(vq.y)) - ${f(SIGHT_BLOCK.half)});
    float vent = clamp((${f(V.half)} - vd) / uPx + 0.5, 0.0, 1.0);
    c = mix(c, base * ${f(V.dark)}, vent);
    // the machined edge of the tile: bright where it faces the lamp, dark where it turns away
    vec2 n = abs(q.x) > abs(q.y) ? vec2(sign(q.x), 0.0) : vec2(0.0, sign(q.y));
    float facing = -dot(n, LIT) * 1.4142;
    float ch = clamp((${f(F.seam + F.chamfer.width)} - edge) / uPx + 0.5, 0.0, 1.0) * min(1.0, ${f(F.chamfer.width)} / uPx);
    c *= 1.0 + ch * (facing > 0.0 ? facing * ${f(F.chamfer.lit)} : facing * ${f(F.chamfer.shade)});
    gSheen *= 1.0 + ch * (facing > 0.0 ? 0.6 : -0.9);
    // a seam thinner than a pixel dims by the share of the pixel it covers
    float seam = clamp((${f(F.seam)} - edge) / uPx + 0.5, 0.0, 1.0) * min(1.0, 2.0 * ${f(F.seam)} / uPx);
    gKeep = 1.0 - seam * 0.9;
    vec4 h = texelFetch(uHeld, ivec2(ti), 0);
    gGlow = h.rgb * h.a * ln(edge - 0.8, 0.075) * ${f(F.heldLine)};
  } else {
    c = uBorder;
    vec2 o = abs(P - ${f(MAP.size / 2)}) - ${f(MAP.size / 2)};
    vec2 cut = o + ${f(MAP.bayTiles * TILE)};
    if (${MAP.bayTiles > 0 ? 'min(cut.x, cut.y) >= 0.0 && max(o.x, o.y) <= 0.0' : 'false'}) {
      vec2 m = sign(${f(MAP.size / 2)} - P); // toward the middle of the board
      float w = ${f((MAP.bayTiles * TILE) / 2)};
      vec2 b = (cut - w) * -m; // position from the bay's center
      int k = m.x > 0.0 ? (m.y < 0.0 ? 0 : 1) : (m.y > 0.0 ? 2 : 3);
      // outer corner clipped, so a bay never reads as a tile to play on
      float corner = dot(b, m);
      float plate = min(w * 0.85 - max(abs(b.x), abs(b.y)), (w * 1.23 + corner) * 0.7071);
      c = mix(c, uBay, clamp(plate / uPx + 0.5, 0.0, 1.0));
      c += uBay * 1.1 * sym(b, ${f(SYMBOL.Upgrade)}, w * 0.64);
      gGlow = uBayTeam[k] * ln(plate - 0.7, 0.1) * smoothstep(w * 0.4, w * 0.56, min(abs(b.x), abs(b.y))) * ${f(F.bayLine)};
    }
    // the slab the board is: its frame with a lip, the side toward the camera, and the ground it stands on
    vec2 mid = P - ${f(MAP.size / 2)}, q = abs(mid);
    const float S = ${f(SIDE)}, D = ${f(OUTLINE[0][0] + OUTLINE[0][1])};
    float slant = (q.x + q.y - D) * 0.7071, straight = max(q.x, q.y) - S;
    float e = max(slant, straight);
    vec2 out2 = sign(mid) * (slant > straight ? vec2(0.7071) : (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0)));
    float lit = 0.5 + 0.5 * dot(out2, vec2(${f(toLamp[0])}, ${f(toLamp[1])}));
    c += uBorder * mix(${f(F.slab.shade)}, ${f(F.slab.lit)}, lit * lit) * ln(e + ${f(F.slab.lip / 2)}, ${f(F.slab.lip / 2)});
    float outside = clamp(e / uPx + 0.5, 0.0, 1.0);
    if (outside > 0.0) {
      // how far down the side a spot is: straight down the screen from the edge above it
      float down = mid.y > 0.0 && q.x < S ? max(q.y - S, q.x + q.y - D) : 1e3;
      float wall = clamp((${f(F.slab.side)} - down) / uPx + 0.5, 0.0, 1.0);
      float ground = ${f(F.around.near)} * exp(-max(e, 0.0) / ${f(F.around.fades)}) * smoothstep(0.0, ${f(F.around.shadow)}, down > 1e2 ? e + 3.0 : down - ${f(F.slab.side - 1)});
      float side = mix(${f(F.slab.wall[0])}, ${f(F.slab.wall[1])}, clamp(down / ${f(F.slab.side)}, 0.0, 1.0));
      gKeep = mix(1.0, mix(ground, side, wall), outside);
      c = mix(c, uBorder, outside);
    }
  }
  gHaze = uFade.w > 0.0 ? smoothstep(uFade.z, uFade.w, distance(P, uFade.xy)) : 0.0;
  diffuseColor.rgb = c;`;
