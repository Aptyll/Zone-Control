// The Starforged board: 60 beveled tile pieces and 4 sunken hangar pads on a dark plinth.
// Every tile is its own raised slab with a sloped edge that the key light catches, so the grid
// reads as separate pieces that fit into one board. The tops are hand-painted into one canvas
// atlas (world-mapped, 512 px per tile): the light is painted in, like a painted board game.
import * as THREE from 'three';
import { MAP, STYLE, TEAMS, tileRing, isBay, bayOwner } from './data.js';
import { mulberry32 } from './rng.js';

const N = MAP.tiles;
const TILE = MAP.tile;
export const BASE_TOP = 0.55; // top of an outer-ring tile
export const BAY_TOP = 0.2;

export function tileTop(c, r) {
  if (isBay(c, r)) return BAY_TOP;
  return BASE_TOP + STYLE.ringHeight[tileRing(c, r)];
}
/** Ground height at a world position (the top of the tile under it). */
export function heightAt(x, z) {
  const c = Math.max(0, Math.min(N - 1, Math.floor((x + 100) / TILE)));
  const r = Math.max(0, Math.min(N - 1, Math.floor((z + 100) / TILE)));
  return tileTop(c, r);
}

// ---------------- geometry ----------------

export function buildTileGeometry() {
  const pos = [], uv = [], tint = [];
  const gap = STYLE.tileGap / 2, bev = STYLE.bevel, drop = 0.32;
  const quad = (a, b, c, d, t) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(p[0], p[1], p[2]);
      uv.push((p[0] + 100) / 200, (p[2] + 100) / 200);
      tint.push(t);
    }
  };
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const x0 = c * TILE - 100 + gap, x1 = (c + 1) * TILE - 100 - gap;
    const z0 = r * TILE - 100 + gap, z1 = (r + 1) * TILE - 100 - gap;
    const top = tileTop(c, r);
    const bay = isBay(c, r);
    const b = bay ? 0.5 : bev;
    const d = bay ? 0.15 : drop;
    const ex = top - d; // height where the bevel meets the vertical edge
    // top face (inset), wound counter-clockwise seen from above
    const T = [[x0 + b, top, z0 + b], [x0 + b, top, z1 - b], [x1 - b, top, z1 - b], [x1 - b, top, z0 + b]];
    const E = [[x0, ex, z0], [x0, ex, z1], [x1, ex, z1], [x1, ex, z0]];
    const Bt = E.map((p) => [p[0], -1.2, p[2]]);
    quad(T[0], T[1], T[2], T[3], 1);
    // bevels: -x, +z, +x, -z
    quad(E[0], E[1], T[1], T[0], 0.92);
    quad(E[1], E[2], T[2], T[1], 0.92);
    quad(E[2], E[3], T[3], T[2], 0.92);
    quad(E[3], E[0], T[0], T[3], 0.92);
    // vertical sides (dark: the gap between tiles)
    quad(Bt[0], Bt[1], E[1], E[0], 0.55);
    quad(Bt[1], Bt[2], E[2], E[1], 0.55);
    quad(Bt[2], Bt[3], E[3], E[2], 0.55);
    quad(Bt[3], Bt[0], E[0], E[3], 0.55);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 1));
  g.computeVertexNormals();
  return g;
}

// The plinth the tiles sit in, plus a raised frame around the board.
export function buildFrameGeometry() {
  const parts = [];
  const add = (w, h, d, x, y, z, part) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    const n = g.attributes.position.count;
    g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    parts.push(g.toNonIndexed());
  };
  add(200, 1.4, 200, 0, -0.9, 0, 0); // floor under the gaps
  const W = 5, H = 1.9;
  for (const s of [-1, 1]) {
    add(200 + W * 2, H, W, 0, H / 2 - 1.1, s * (100 + W / 2), 1);
    add(W, H, 200, s * (100 + W / 2), H / 2 - 1.1, 0, 1);
    add(200 + W * 2 + 1.2, 0.18, 0.6, 0, H - 1.1 + 0.02, s * (100 + 0.6), 2); // bronze lip
    add(0.6, 0.18, 200 + 1.2, s * (100 + 0.6), H - 1.1 + 0.02, 0, 2);
  }
  add(200 + W * 2 + 6, 2.0, 200 + W * 2 + 6, 0, -2.2, 0, 1); // base step
  return mergeSimple(parts);
}

function mergeSimple(list) {
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), part = new Float32Array(count);
  let o = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    part.set(g.attributes.part.array, o);
    o += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('part', new THREE.BufferAttribute(part, 1));
  return g;
}

// ---------------- painting ----------------

const PX = 512; // pixels per tile in the color atlas
const EPX = 256; // pixels per tile in the glow atlas

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}
function rgba(h, a) {
  const [r, g, b] = hexToRgb(h);
  return `rgba(${r},${g},${b},${a})`;
}

function stroke(ctx, x, y, len, w, ang, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, len / 2, w / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Loose painterly texture: many soft, low-alpha strokes in a few tones of the base color.
function brushField(ctx, rng, pal, count, size, dirBias = null) {
  for (let i = 0; i < count; i++) {
    const x = rng() * PX, y = rng() * PX;
    const t = rng();
    const col = t < 0.45 ? pal.light : t < 0.85 ? pal.dark : pal.base;
    const ang = dirBias === null ? rng() * Math.PI : dirBias + (rng() - 0.5) * 0.6;
    stroke(ctx, x, y, size * (0.6 + rng()), size * (0.18 + rng() * 0.25), ang, rgba(col, 0.05 + rng() * 0.07));
  }
}

// Painted light: top-left of each piece warmer and lighter, bottom-right cooler and darker.
function bakedLight(ctx, pal, strength = 1) {
  const g = ctx.createLinearGradient(0, 0, PX, PX);
  g.addColorStop(0, rgba(pal.light, 0.32 * strength));
  g.addColorStop(0.5, 'rgba(0,0,0,0)');
  g.addColorStop(1, rgba(pal.dark, 0.42 * strength));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, PX, PX);
}

// Edge treatment that sells "separate piece": a soft inner shadow plus a lit top-left rim.
function pieceEdges(ctx, pal) {
  const m = 46;
  for (const [x, y, w, h, gx0, gy0, gx1, gy1] of [
    [0, 0, PX, m, 0, 0, 0, m], [0, PX - m, PX, m, 0, PX, 0, PX - m],
    [0, 0, m, PX, 0, 0, m, 0], [PX - m, 0, m, PX, PX, 0, PX - m, 0],
  ]) {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, 'rgba(8,8,12,0.42)');
    g.addColorStop(1, 'rgba(8,8,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }
  ctx.strokeStyle = rgba(pal.light, 0.35);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(10, PX - 30); ctx.lineTo(10, 10); ctx.lineTo(PX - 30, 10);
  ctx.stroke();
}

function pebble(ctx, rng, x, y, r, pal) {
  ctx.fillStyle = rgba(pal.dark, 0.5);
  ctx.beginPath(); ctx.ellipse(x + r * 0.35, y + r * 0.35, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = mix(pal.base, pal.light, 0.3 + rng() * 0.4);
  ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.78, rng() * 3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = rgba('#fff3dc', 0.22);
  ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.3, r * 0.45, r * 0.3, -0.6, 0, Math.PI * 2); ctx.fill();
}

// Ring 0, outpost ground: packed dust, pebbles, dry scrub and vehicle tracks.
function paintOutpost(ctx, rng, pal, c, r) {
  brushField(ctx, rng, pal, 700, 60);
  brushField(ctx, rng, pal, 500, 22);
  // tracks
  if (rng() < 0.55) {
    const horiz = rng() < 0.5, off = 140 + rng() * 230;
    for (const k of [0, 46]) {
      ctx.strokeStyle = rgba(pal.dark, 0.22);
      ctx.lineWidth = 16;
      ctx.beginPath();
      for (let t = 0; t <= 1.001; t += 0.05) {
        const a = t * PX, b = off + k + Math.sin(t * 3 + c) * 18;
        if (t === 0) horiz ? ctx.moveTo(a, b) : ctx.moveTo(b, a);
        else horiz ? ctx.lineTo(a, b) : ctx.lineTo(b, a);
      }
      ctx.stroke();
    }
  }
  // scrub tufts in a muted olive
  for (let i = 0; i < 22; i++) {
    const x = rng() * PX, y = rng() * PX;
    for (let k = 0; k < 7; k++) {
      const a = -Math.PI / 2 + (rng() - 0.5) * 1.6;
      stroke(ctx, x + Math.cos(a) * 6, y + Math.sin(a) * 6, 16 + rng() * 10, 3, a, rgba(rng() < 0.5 ? '#6f7046' : '#8a8455', 0.55));
    }
  }
  for (let i = 0; i < 40; i++) pebble(ctx, rng, rng() * PX, rng() * PX, 3 + rng() * 6, pal);
  // a couple of bigger painted boulders
  for (let i = 0; i < 2; i++) pebble(ctx, rng, 60 + rng() * 390, 60 + rng() * 390, 14 + rng() * 10, pal);
}

function rivet(ctx, x, y, pal) {
  ctx.fillStyle = rgba(pal.dark, 0.7);
  ctx.beginPath(); ctx.arc(x + 1.5, y + 1.5, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = mix(pal.base, pal.light, 0.7);
  ctx.beginPath(); ctx.arc(x, y, 3.4, 0, Math.PI * 2); ctx.fill();
}

// Ring 1, industrial plating: big welded plates, rivets, worn hazard edging.
function paintIndustrial(ctx, rng, pal, c, r) {
  const n = 2, s = PX / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = i * s, y = j * s;
    const g = ctx.createLinearGradient(x, y, x + s, y + s);
    const v = rng() * 0.25;
    g.addColorStop(0, mix(pal.base, pal.light, 0.25 + v));
    g.addColorStop(1, mix(pal.base, pal.dark, 0.25 + v));
    ctx.fillStyle = g;
    ctx.fillRect(x, y, s, s);
  }
  valueClouds(ctx, rng, pal, 6);
  brushField(ctx, rng, pal, 700, 50, (c + r) % 2 ? 0 : Math.PI / 2);
  // seams: dark groove with a light lip
  for (let k = 0; k <= n; k++) {
    const p = k * s;
    ctx.fillStyle = rgba(pal.dark, 0.85);
    ctx.fillRect(p - 4, 0, 7, PX); ctx.fillRect(0, p - 4, PX, 7);
    ctx.fillStyle = rgba(pal.light, 0.4);
    ctx.fillRect(p + 3, 0, 2, PX); ctx.fillRect(0, p + 3, PX, 2);
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    for (const [a, b] of [[18, 18], [s - 18, 18], [18, s - 18], [s - 18, s - 18], [s / 2, 18], [s / 2, s - 18]]) rivet(ctx, i * s + a, j * s + b, pal);
  }
  // hazard edging on one plate in three
  if (rng() < 0.4) {
    const y = rng() < 0.5 ? 30 : PX - 62;
    ctx.save();
    ctx.beginPath(); ctx.rect(40, y, PX - 80, 32); ctx.clip();
    ctx.fillStyle = rgba('#2a2723', 0.55); ctx.fillRect(40, y, PX - 80, 32);
    ctx.fillStyle = rgba(pal.accent, 0.5);
    for (let x = 0; x < PX; x += 44) {
      ctx.beginPath(); ctx.moveTo(x, y + 32); ctx.lineTo(x + 22, y + 32); ctx.lineTo(x + 54, y); ctx.lineTo(x + 32, y); ctx.fill();
    }
    ctx.restore();
  }
  // scratches and grime
  for (let i = 0; i < 26; i++) {
    const x = rng() * PX, y = rng() * PX, a = rng() * Math.PI;
    ctx.strokeStyle = rgba(pal.light, 0.18); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 40, y + Math.sin(a) * 40); ctx.stroke();
  }
  for (let i = 0; i < 12; i++) stroke(ctx, rng() * PX, rng() * PX, 90, 40, rng() * 3, rgba('#1a1612', 0.08));
  // worn stencil: the tile's board coordinate, like a sector marking on a deck plate
  ctx.save();
  ctx.font = '700 64px Inter, sans-serif';
  ctx.fillStyle = rgba(pal.light, 0.22);
  ctx.translate(s * 0.5, s * 0.5 + 22);
  ctx.textAlign = 'center';
  ctx.fillText(`${'ABCDEFGH'[c]}${r + 1}`, 0, 0);
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, rad) {
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

// Ring 2, tech deck: inset panels with painted bevels, channels and vents. Three layouts,
// rotated per tile, so the deck does not read as one stamp repeated.
function insetPanel(ctx, pal, x, y, w, h, vents) {
  roundRect(ctx, x, y, w, h, 14);
  ctx.fillStyle = rgba(pal.dark, 0.6); ctx.fill();
  roundRect(ctx, x + 5, y + 5, w - 10, h - 10, 11);
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, mix(pal.base, pal.light, 0.45));
  g.addColorStop(1, mix(pal.base, pal.dark, 0.25));
  ctx.fillStyle = g; ctx.fill();
  if (vents) {
    ctx.fillStyle = rgba(pal.dark, 0.65);
    const n = Math.floor((h - 40) / 16);
    for (let k = 0; k < n; k++) ctx.fillRect(x + 22, y + 22 + k * 16, w - 44, 6);
  }
}
function paintTech(ctx, rng, pal, c, r, ectx) {
  brushField(ctx, rng, pal, 450, 44);
  const layout = (c * 2 + r * 3) % 3;
  const cx = PX / 2, cy = PX / 2;
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(((c + r * 3) % 4) * Math.PI / 2); ctx.translate(-cx, -cy);
  const m = 34;
  let socket = 0;
  if (layout === 0) {
    const s = (PX - m * 2) / 3;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (i === 1 && j === 1) continue;
      insetPanel(ctx, pal, m + i * s + 6, m + j * s + 6, s - 12, s - 12, (i + j * 2 + c) % 4 === 0);
    }
    socket = 62;
  } else if (layout === 1) {
    insetPanel(ctx, pal, m, m, PX - m * 2, 150, false);
    insetPanel(ctx, pal, m, m + 166, 200, PX - m * 2 - 166, true);
    insetPanel(ctx, pal, m + 216, m + 166, PX - m * 2 - 216, 130, false);
    insetPanel(ctx, pal, m + 216, m + 312, PX - m * 2 - 216, PX - m * 2 - 312, false);
    // a cable trunk along the long panel
    ctx.strokeStyle = rgba(pal.dark, 0.9); ctx.lineWidth = 14;
    ctx.beginPath(); ctx.moveTo(m + 30, m + 75); ctx.lineTo(PX - m - 30, m + 75); ctx.stroke();
    ctx.strokeStyle = rgba(pal.accent, 0.4); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(m + 30, m + 75); ctx.lineTo(PX - m - 30, m + 75); ctx.stroke();
  } else {
    for (const k of [0, 1, 2]) {
      const o = m + k * 52;
      roundRect(ctx, o, o, PX - o * 2, PX - o * 2, 20);
      ctx.strokeStyle = rgba(k % 2 ? pal.light : pal.dark, 0.55); ctx.lineWidth = 10; ctx.stroke();
    }
    insetPanel(ctx, pal, m + 160, m + 160, PX - (m + 160) * 2, PX - (m + 160) * 2, false);
    socket = 48;
  }
  if (socket) {
    ctx.fillStyle = rgba(pal.dark, 0.85);
    ctx.beginPath(); ctx.arc(cx, cy, socket, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = mix(pal.base, pal.light, 0.6); ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(cx, cy, socket - 12, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = rgba(pal.accent, 0.45); ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(m, cy); ctx.lineTo(cx - socket, cy); ctx.moveTo(cx + socket, cy); ctx.lineTo(PX - m, cy);
    ctx.stroke();
    // a faint glow only in the socket core (the tech zone stays mostly unlit)
    const ex = EPX / PX;
    ectx.save();
    ectx.translate(c * EPX, r * EPX);
    ectx.strokeStyle = 'rgba(121,194,196,0.3)'; ectx.lineWidth = 2.5;
    ectx.beginPath(); ectx.arc(cx * ex, cy * ex, (socket - 12) * ex, 0, Math.PI * 2); ectx.stroke();
    ectx.restore();
  }
  ctx.restore();
}

// Ring 3, relic stone: dark flagstones cut by gold inlay arcs centered on the relic, with
// thin energy cracks (the only glowing ground on the board).
function paintRelic(ctx, rng, pal, c, r, ectx) {
  brushField(ctx, rng, pal, 650, 70);
  // flagstones
  const cells = 4, s = PX / cells;
  for (let i = 0; i < cells; i++) for (let j = 0; j < cells; j++) {
    const x = i * s + (rng() - 0.5) * 10, y = j * s + (rng() - 0.5) * 10;
    roundRect(ctx, x + 6, y + 6, s - 12, s - 12, 10);
    ctx.fillStyle = rgba(rng() < 0.5 ? pal.light : pal.dark, 0.18 + rng() * 0.12);
    ctx.fill();
    ctx.strokeStyle = rgba('#120f1a', 0.55); ctx.lineWidth = 4; ctx.stroke();
  }
  // world-centered gold arcs: the atlas cell's origin in world units
  const wx0 = c * TILE - 100, wz0 = r * TILE - 100;
  const toPx = PX / TILE;
  ctx.save();
  ctx.translate(-wx0 * toPx, -wz0 * toPx);
  for (const rad of [9, 15.5, 22.5]) {
    ctx.strokeStyle = rgba('#120f1a', 0.7); ctx.lineWidth = 16;
    ctx.beginPath(); ctx.arc(0, 0, rad * toPx, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = rgba(pal.accent, 0.75); ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(0, 0, rad * toPx, 0, Math.PI * 2); ctx.stroke();
  }
  // radial spokes and glyph ticks
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    ctx.strokeStyle = rgba(pal.accent, 0.45); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 9 * toPx, Math.sin(a) * 9 * toPx); ctx.lineTo(Math.cos(a) * 15.5 * toPx, Math.sin(a) * 15.5 * toPx); ctx.stroke();
    for (let q = 0; q < 3; q++) {
      const b = a + (q - 1) * 0.06 + Math.PI / 16;
      ctx.fillStyle = rgba(pal.accent, 0.5);
      ctx.beginPath(); ctx.arc(Math.cos(b) * 19 * toPx, Math.sin(b) * 19 * toPx, 5, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
  // glow: inner arc and cracks
  const e = EPX / TILE;
  ectx.save();
  ectx.beginPath(); ectx.rect(c * EPX, r * EPX, EPX, EPX); ectx.clip();
  ectx.translate(c * EPX - wx0 * e, r * EPX - wz0 * e);
  ectx.strokeStyle = 'rgba(127,224,212,0.5)'; ectx.lineWidth = 1.6;
  ectx.beginPath(); ectx.arc(0, 0, 9 * e, 0, Math.PI * 2); ectx.stroke();
  ectx.strokeStyle = 'rgba(180,140,255,0.45)'; ectx.lineWidth = 1.5;
  ectx.beginPath(); ectx.arc(0, 0, 15.5 * e, 0, Math.PI * 2); ectx.stroke();
  const crng = mulberry32(99 + c * 7 + r * 13);
  for (let k = 0; k < 7; k++) {
    let a = crng() * Math.PI * 2, rr = 5 + crng() * 3;
    let x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    ectx.strokeStyle = `rgba(127,224,212,${0.35 + crng() * 0.3})`; ectx.lineWidth = 1.4;
    ectx.beginPath(); ectx.moveTo(x * e, y * e);
    for (let q = 0; q < 6; q++) {
      a += (crng() - 0.5) * 0.9;
      x += Math.cos(a) * 2.2; y += Math.sin(a) * 2.2;
      ectx.lineTo(x * e, y * e);
    }
    ectx.stroke();
  }
  ectx.restore();
}

// Upgrade bay: a sunken hangar pad with a landing circle, chevrons and the owner's markings.
function paintBay(ctx, rng, pal, c, r, owner) {
  const team = TEAMS[owner];
  const g = ctx.createLinearGradient(0, 0, PX, PX);
  g.addColorStop(0, pal.light); g.addColorStop(1, pal.dark);
  ctx.fillStyle = g; ctx.fillRect(0, 0, PX, PX);
  brushField(ctx, rng, { base: pal.base, light: pal.light, dark: pal.dark }, 400, 50);
  // hazard border
  ctx.save();
  ctx.beginPath(); ctx.rect(14, 14, PX - 28, PX - 28); ctx.rect(40, 40, PX - 80, PX - 80); ctx.clip('evenodd');
  ctx.fillStyle = rgba('#1b1b1d', 0.8); ctx.fillRect(0, 0, PX, PX);
  ctx.fillStyle = rgba(pal.mark, 0.6);
  for (let x = -PX; x < PX * 2; x += 46) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 22, 0); ctx.lineTo(x + 22 + PX, PX); ctx.lineTo(x + PX, PX); ctx.fill();
  }
  ctx.restore();
  // landing circle
  const cx = PX / 2, cy = PX / 2;
  ctx.strokeStyle = rgba('#d8d2c2', 0.5); ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(cx, cy, 150, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = rgba(team.paint, 0.75); ctx.lineWidth = 6;
  ctx.setLineDash([40, 22]);
  ctx.beginPath(); ctx.arc(cx, cy, 128, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // team corner brackets
  ctx.strokeStyle = rgba(team.paint, 0.85); ctx.lineWidth = 9;
  for (const [x, y, sx, sy] of [[60, 60, 1, 1], [PX - 60, 60, -1, 1], [60, PX - 60, 1, -1], [PX - 60, PX - 60, -1, -1]]) {
    ctx.beginPath(); ctx.moveTo(x, y + sy * 46); ctx.lineTo(x, y); ctx.lineTo(x + sx * 46, y); ctx.stroke();
  }
  // chevrons pointing toward the board center
  const ang = Math.atan2(-((r + 0.5) * TILE - 100), -((c + 0.5) * TILE - 100));
  ctx.save();
  ctx.translate(cx, cy); ctx.rotate(ang);
  ctx.fillStyle = rgba('#d8d2c2', 0.55);
  for (let k = 0; k < 3; k++) {
    const x = 160 + k * 30;
    ctx.beginPath(); ctx.moveTo(x, -26); ctx.lineTo(x + 18, 0); ctx.lineTo(x, 26); ctx.lineTo(x - 10, 26); ctx.lineTo(x + 8, 0); ctx.lineTo(x - 10, -26); ctx.fill();
  }
  ctx.restore();
}

// Big soft value clouds: the broad light-and-dark variation a painter blocks in first.
function valueClouds(ctx, rng, pal, n = 7) {
  for (let i = 0; i < n; i++) {
    const x = rng() * PX, y = rng() * PX, rad = 90 + rng() * 170;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    const c = rng() < 0.5 ? pal.light : pal.dark;
    g.addColorStop(0, rgba(c, 0.22 + rng() * 0.12));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, PX, PX);
  }
}

export function paintBoard() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PX * N;
  const ctx = canvas.getContext('2d');
  const glow = document.createElement('canvas');
  glow.width = glow.height = EPX * N;
  const ectx = glow.getContext('2d');
  ectx.fillStyle = '#000'; ectx.fillRect(0, 0, glow.width, glow.height);

  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const rng = mulberry32(1000 + r * 31 + c * 7);
    ctx.save();
    ctx.translate(c * PX, r * PX);
    ctx.beginPath(); ctx.rect(0, 0, PX, PX); ctx.clip();
    if (isBay(c, r)) {
      paintBay(ctx, rng, STYLE.bay, c, r, bayOwner(c, r));
      pieceEdges(ctx, STYLE.bay);
    } else {
      const ring = tileRing(c, r);
      const pal = STYLE.ring[ring];
      // each piece gets a slightly different base value so neighbors read as separate tiles
      const v = (rng() - 0.5) * 0.22;
      ctx.fillStyle = v > 0 ? mix(pal.base, pal.light, v) : mix(pal.base, pal.dark, -v);
      ctx.fillRect(0, 0, PX, PX);
      if (ring !== 1) valueClouds(ctx, rng, pal);
      if (ring === 0) paintOutpost(ctx, rng, pal, c, r);
      else if (ring === 1) paintIndustrial(ctx, rng, pal, c, r);
      else if (ring === 2) paintTech(ctx, rng, pal, c, r, ectx);
      else paintRelic(ctx, rng, pal, c, r, ectx);
      bakedLight(ctx, pal);
      pieceEdges(ctx, pal);
    }
    ctx.restore();
  }
  return { canvas, glow };
}
