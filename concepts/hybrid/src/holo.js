// The holo layer: everything the board "projects" (the holo-map concept's idea), drawn once into a
// single texture that lies over the whole board. Kept dim on purpose: it explains the board to a new
// player (which unit each tile spawns, where the ring borders and bays are, where your army rallies)
// without competing with the pieces.

import * as THREE from 'three';
import { FOOTPRINT } from './shapes.js';
import { GROUND, TEAMS, ACCENT } from './palette.js';
import { TILES, TILE, HALF, tileRing, isBay, bayOwner, RING_UNIT, UNIT_NAME, BUNKERS, RALLY } from './scenario.js';

const SIZE = 4096;
const EXT = HALF + 2; // the texture covers [-EXT, EXT] on both axes

export function makeHoloTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = SIZE;
  const g = cv.getContext('2d');
  const k = SIZE / (2 * EXT);
  const X = (x) => (x + EXT) * k;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  const rgba = (hex, a) => {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };
  const icon = (key, cx, cz, size, fill) => {
    const fp = FOOTPRINT[key];
    const ext = Math.max(...fp.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z))));
    const s = (size / ext) * k;
    g.beginPath();
    // Pieces face +x in model space; on the board labels they point up the screen (-z).
    fp.forEach(([x, z], i) => {
      const px = X(cx) + z * s, pz = X(cz) - x * s;
      i ? g.lineTo(px, pz) : g.moveTo(px, pz);
    });
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };

  // Tile corner marks: small crosses where four tiles meet.
  g.strokeStyle = rgba(ACCENT.holo, 0.32);
  g.lineWidth = 0.13 * k;
  for (let j = 1; j < TILES; j++) for (let i = 1; i < TILES; i++) {
    const x = -HALF + i * TILE, z = -HALF + j * TILE, a = 0.9;
    g.beginPath();
    g.moveTo(X(x - a), X(z)); g.lineTo(X(x + a), X(z));
    g.moveTo(X(x), X(z - a)); g.lineTo(X(x), X(z + a));
    g.stroke();
  }

  // Per-tile labels: the unit this tile spawns, in the ring's own line color.
  g.textBaseline = 'middle';
  for (let j = 0; j < TILES; j++) for (let i = 0; i < TILES; i++) {
    const x0 = -HALF + i * TILE, z0 = -HALF + j * TILE;
    if (isBay(i, j)) {
      const o = bayOwner(i, j);
      const cx = x0 + TILE / 2, cz = z0 + TILE / 2;
      // Upgrade arrow and label in the owner's color.
      g.fillStyle = rgba(TEAMS[o].light, 0.3);
      g.beginPath();
      const s = 2.6;
      g.moveTo(X(cx), X(cz - 1.6 * s));
      g.lineTo(X(cx + 1.3 * s), X(cz - 0.2 * s));
      g.lineTo(X(cx + 0.5 * s), X(cz - 0.2 * s));
      g.lineTo(X(cx + 0.5 * s), X(cz + 1.1 * s));
      g.lineTo(X(cx - 0.5 * s), X(cz + 1.1 * s));
      g.lineTo(X(cx - 0.5 * s), X(cz - 0.2 * s));
      g.lineTo(X(cx - 1.3 * s), X(cz - 0.2 * s));
      g.closePath();
      g.fill();
      g.font = `600 ${1.45 * k}px Inter, sans-serif`;
      g.textAlign = 'center';
      g.fillStyle = rgba(TEAMS[o].light, 0.34);
      drawSpaced(g, 'UPGRADE BAY', X(cx), X(cz + 5.6), 0.32 * k);
      continue;
    }
    const r = tileRing(i, j);
    const unit = RING_UNIT[r];
    const col = GROUND.ringLine[r];
    const a = r === 3 ? 0.26 : 0.2;
    const lx = x0 + 2.4, lz = z0 + TILE - 2.2;
    icon(unit, lx + 0.4, lz, 0.85, rgba(col, a + 0.04));
    g.font = `600 ${1.05 * k}px Inter, sans-serif`;
    g.textAlign = 'left';
    g.fillStyle = rgba(col, a);
    drawSpaced(g, `${UNIT_NAME[unit].toUpperCase()}S`, X(lx + 1.8), X(lz), 0.24 * k);
  }

  // Your rally line: from your front bunker to the army's rally point, as dashes and chevrons.
  const from = BUNKERS.filter((b) => b.team === RALLY.team).sort((a, b) => Math.hypot(a.x - RALLY.to.x, a.z - RALLY.to.z) - Math.hypot(b.x - RALLY.to.x, b.z - RALLY.to.z))[0];
  if (from) {
    const c = TEAMS[RALLY.team].light;
    const dx = RALLY.to.x - from.x, dz = RALLY.to.z - from.z, len = Math.hypot(dx, dz);
    const ux = dx / len, uz = dz / len;
    g.strokeStyle = rgba(c, 0.38);
    g.lineWidth = 0.22 * k;
    g.setLineDash([1.1 * k, 0.9 * k]);
    g.beginPath();
    g.moveTo(X(from.x + ux * 4), X(from.z + uz * 4));
    g.lineTo(X(RALLY.to.x - ux * 1.5), X(RALLY.to.z - uz * 1.5));
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 0.26 * k;
    for (let d = 8; d < len - 4; d += 6) {
      const px = from.x + ux * d, pz = from.z + uz * d;
      g.beginPath();
      g.moveTo(X(px - ux * 0.7 - uz * 0.8), X(pz - uz * 0.7 + ux * 0.8));
      g.lineTo(X(px), X(pz));
      g.lineTo(X(px - ux * 0.7 + uz * 0.8), X(pz - uz * 0.7 - ux * 0.8));
      g.stroke();
    }
    g.strokeStyle = rgba(c, 0.5);
    g.beginPath();
    g.arc(X(RALLY.to.x), X(RALLY.to.z), 1.5 * k, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = rgba(c, 0.5);
    g.beginPath();
    g.arc(X(RALLY.to.x), X(RALLY.to.z), 0.35 * k, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function drawSpaced(g, text, x, y, spacing) {
  const widths = [...text].map((ch) => g.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (text.length - 1);
  let cx = g.textAlign === 'center' ? x - total / 2 : x;
  const align = g.textAlign;
  g.textAlign = 'left';
  [...text].forEach((ch, i) => { g.fillText(ch, cx, y); cx += widths[i] + spacing; });
  g.textAlign = align;
}
