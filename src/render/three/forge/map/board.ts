import { BufferAttribute, BufferGeometry, CanvasTexture, Color, Mesh, NoColorSpace, type DataArrayTexture } from 'three';
import { MAP, RING_SPAWN, TILE, UNIT_STATS } from '../../../../config';
import { bayAt, tileRing } from '../../../../sim/map';
import { traceUnitShape } from '../../../shapes';
import { forgeMaterial } from './shading';
import { MAP_STYLE as S } from './style';

const VARIANTS = 3;
const STENCIL_W = 1024;
const STENCIL_H = 160;

/** Small deterministic hash, 0..1. */
function hash(a: number, b: number, c = 0): number {
  const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return v - Math.floor(v);
}

/** One row per ring: the unit's shape and name, white on black, painted on every slab of that ring. */
function stencils(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = STENCIL_W;
  c.height = STENCIL_H * 4;
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  t.flipY = false;
  t.anisotropy = 4;
  const paint = () => {
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${STENCIL_H * 0.66}px Rajdhani, "Arial Narrow", system-ui, sans-serif`;
    for (let r = 0; r < 4; r++) {
      const y = STENCIL_H * (r + 0.5);
      ctx.beginPath();
      traceUnitShape(ctx, RING_SPAWN[r], 72, y, 44, -Math.PI / 2);
      ctx.fill();
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '14px';
      ctx.fillText(UNIT_STATS[RING_SPAWN[r]].plural.toUpperCase(), 160, y + 6);
    }
    // stencil bridges: thin gaps where the plate held together
    ctx.fillStyle = '#000';
    for (let x = 196; x < c.width; x += 192) ctx.fillRect(x, 0, 4, c.height);
    t.needsUpdate = true;
  };
  paint();
  void document.fonts?.ready.then(paint);
  return t;
}

/** The 60 slabs in one mesh. Each picks one of its ring's variants and a quarter turn, so repeats are hard to spot. */
export function createBoard(color: DataArrayTexture, data: DataArrayTexture, mask: DataArrayTexture): Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const info: number[] = []; // layer, quarter turns, ring, tone
  const idx: number[] = [];
  const n = MAP.tiles;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (bayAt((col + 0.5) * TILE, (row + 0.5) * TILE) >= 0) continue;
      const ring = tileRing(col, row);
      let turn = Math.floor(hash(col, row) * 4);
      // the center court's arcs must swing round the watchtower
      if (ring === 3) turn = col < n / 2 ? (row < n / 2 ? 0 : 1) : row < n / 2 ? 3 : 2;
      const variant = ring === 3 ? (col + row * 2) % VARIANTS : Math.floor(hash(col, row, 5) * VARIANTS);
      const layer = ring * VARIANTS + variant;
      const tone = 1 + (hash(col, row, 9) - 0.5) * 2 * S.board.tileVariation;
      const o = pos.length / 3;
      for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        pos.push((col + u) * TILE, 0, (row + v) * TILE);
        uv.push(u, v);
        info.push(layer, turn, ring, tone);
      }
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aUv', new BufferAttribute(new Float32Array(uv), 2));
  g.setAttribute('aInfo', new BufferAttribute(new Float32Array(info), 4));
  g.setIndex(idx);
  const b = S.board;
  const mat = forgeMaterial({
    key: 'board',
    uniforms: {
      uTileColor: { value: color },
      uTileData: { value: data },
      uTileMask: { value: mask },
      uStencil: { value: stencils() },
      uPaint: { value: b.ringPaint.map((c) => new Color(c)) },
      uGain: { value: [...b.gain] },
      uCalm: { value: [...b.calm] },
      uGrey: { value: [...b.grey] },
      uDirt: { value: new Color(b.dirt) },
      uMoss: { value: new Color(b.moss) },
    },
    vertexHead: 'attribute vec2 aUv;\nattribute vec4 aInfo;\nvarying vec2 vTileUv;\nflat varying vec4 vInfo;',
    vertexEnd: 'vTileUv = aUv;\nvInfo = aInfo;',
    fragmentHead: /* glsl */ `
      uniform sampler2DArray uTileColor;
      uniform sampler2DArray uTileData;
      uniform sampler2DArray uTileMask;
      uniform sampler2D uStencil;
      uniform sampler2D uMacro;
      uniform vec3 uPaint[4];
      uniform float uGain[4];
      uniform float uCalm[4];
      uniform float uGrey[4];
      uniform vec3 uDirt;
      uniform vec3 uMoss;
      varying vec2 vTileUv;
      flat varying vec4 vInfo;
      vec2 turnUv(vec2 p, float k) {
        return k < 0.5 ? p : k < 1.5 ? vec2(p.y, -p.x) : k < 2.5 ? -p : vec2(-p.y, p.x);
      }`,
    surface: /* glsl */ `
      int ring = int(vInfo.z + 0.5);
      vec2 c = vTileUv - 0.5;
      vec3 t = vec3(turnUv(c, vInfo.y) + 0.5, vInfo.x);
      vec3 alb = texture(uTileColor, t).rgb;
      alb = mix(alb, textureLod(uTileColor, t, 9.0).rgb, uCalm[ring]);
      alb = mix(alb, vec3(dot(alb, vec3(0.3, 0.55, 0.15))), uGrey[ring]);
      vec3 d = texture(uTileData, t).rgb;
      vec3 m = texture(uTileMask, t).rgb;
      // back from texture space to the world: undo the quarter turn (image y points north)
      vec2 nxy = d.xy * 2.0 - 1.0;
      nxy = turnUv(vec2(nxy.x, -nxy.y), mod(4.0 - vInfo.y, 4.0)) * ${f(b.normalStrength)};
      // grain that only matters up close
      vec2 gp = vForgeW.xz;
      vec3 grain = texture(uKitData, vec3(gp * 0.31, 6.0)).rgb;
      vec3 grainC = texture(uKitColor, vec3(gp * 0.31, 6.0)).rgb;
      nxy += (grain.xy * 2.0 - 1.0) * vec2(1.0, -1.0) * 0.35;
      alb *= 0.72 + 0.62 * grainC.g;
      sNormal = normalize(vec3(nxy.x, sqrt(max(0.05, 1.0 - dot(nxy, nxy))), nxy.y));
      sRough = d.z;
      sMetal = m.y;
      sAO = m.x;
      alb *= mix(0.55, 1.0, m.x);
      vec3 mac = texture2D(uMacro, vForgeW.xz / ${f(MAP.size)}).rgb;
      alb *= uGain[ring] * vInfo.w * (0.82 + 0.36 * mac.b);

      // paint: a line on the frame wherever a slab faces the next ring inward or the board's edge
      float wear = smoothstep(0.30, 0.52, grainC.g + 0.25 * (m.z - 0.6) + 0.35 * (mac.b - 0.5));
      vec2 q = abs(vForgeW.xz - ${f(MAP.size / 2)});
      float sq = max(q.x, q.y);
      float edge = ${f(MAP.size / 2)} - float(ring) * ${f(TILE)};
      float line = smoothstep(0.98, 0.94, abs(edge - sq - 0.84) + 0.75);
      float ends = 1.0;
      vec2 tc = abs(c) * ${f(TILE)};
      ends *= step(min(tc.x, tc.y), 9.2);
      float paint = line * ends * wear;
      // stencil along the south edge of the inlay: which unit this slab makes
      vec2 sp = (vTileUv * ${f(TILE)} - vec2(2.3, 20.75)) / vec2(12.2, 1.906);
      float label = 0.0;
      if (sp.x > 0.0 && sp.x < 1.0 && sp.y > 0.0 && sp.y < 1.0) {
        label = texture2D(uStencil, vec2(sp.x, (sp.y + float(ring)) * 0.25)).r * (0.72 + 0.28 * wear);
      }
      paint = max(paint * ${f(b.paintAlpha)}, label * ${f(b.stencilAlpha)});
      alb = mix(alb, uPaint[ring], paint);
      sMetal *= 1.0 - paint;
      sRough = mix(sRough, 0.75, paint);

      // grime and moss ignore the seams, which ties the slabs together
      float low = 1.0 - smoothstep(0.35, 0.75, m.z);
      float dirt = clamp(mac.r * (0.55 + 0.9 * low) * (0.6 + 0.8 * grainC.g), 0.0, 1.0) * ${f(b.dirtAmount)} * (1.0 - label * 0.8);
      alb = mix(alb, uDirt * (0.7 + 0.6 * grainC.g), dirt);
      sMetal *= 1.0 - dirt;
      sRough = mix(sRough, 0.95, dirt);
      float moss = mac.g * smoothstep(0.75, 0.5, m.z + 0.35 * (grainC.g - 0.4)) * step(float(ring), 1.5) * ${f(b.mossAmount)} * (1.0 - label);
      alb = mix(alb, uMoss, moss);
      sRough = mix(sRough, 0.97, moss);
      diffuseColor.rgb = alb;`,
  });
  const mesh = new Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

function f(n: number): string {
  return n.toFixed(5);
}
