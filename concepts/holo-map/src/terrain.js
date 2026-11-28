// The war-room table: a metal terrain plate with panel lines, ring tints, a tactical
// grid, ring labels, territory tint and a bezel frame. All textures are drawn in code.
import * as THREE from 'three';
import { MAP, PALETTE, TEAMS, UNIT_PLURALS } from './data.js';
import { SILHOUETTES } from './geom.js';
import { mulberry32 } from './rng.js';

const PX = 4096;
const S = PX / MAP.size; // pixels per world unit

const toPx = (w) => (w + MAP.half) * S;

function ringOf(x, z) {
  const c = Math.max(Math.abs(x), Math.abs(z));
  if (c >= 70) return 0;
  if (c >= 45) return 1;
  if (c >= 20) return 2;
  return 3;
}

function drawSilhouette(ctx, type, cx, cy, scale, rot = -Math.PI / 2) {
  const pts = SILHOUETTES[type];
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const rx = x * Math.cos(rot) - y * Math.sin(rot);
    const ry = x * Math.sin(rot) + y * Math.cos(rot);
    if (i === 0) ctx.moveTo(cx + rx * scale, cy + ry * scale);
    else ctx.lineTo(cx + rx * scale, cy + ry * scale);
  });
  ctx.closePath();
}

export function buildTerrain(scenario, maxAniso) {
  const rng = mulberry32(9001);
  const albedo = document.createElement('canvas');
  const bump = document.createElement('canvas');
  const emis = document.createElement('canvas');
  for (const c of [albedo, bump, emis]) { c.width = PX; c.height = PX; }
  const A = albedo.getContext('2d');
  const B = bump.getContext('2d');
  const E = emis.getContext('2d');

  // --- ring fills (albedo) ---
  const halves = MAP.rings;
  for (let r = 0; r < 4; r++) {
    const h = halves[r];
    A.fillStyle = PALETTE.ringAlbedo[r];
    A.fillRect(toPx(-h), toPx(-h), h * 2 * S, h * 2 * S);
  }
  B.fillStyle = '#808080';
  B.fillRect(0, 0, PX, PX);
  E.fillStyle = '#000';
  E.fillRect(0, 0, PX, PX);

  // --- panel tiles: 10 world units, like the original's open grid of tiles ---
  const tile = 10 * S;
  for (let ty = 0; ty < 20; ty++) {
    for (let tx = 0; tx < 20; tx++) {
      const x0 = tx * tile, y0 = ty * tile;
      const wx = tx * 10 - 95, wz = ty * 10 - 95;
      const ring = ringOf(wx, wz);
      // value variation per tile
      const v = (rng() - 0.5) * 0.09;
      A.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v * 1.3})`;
      A.fillRect(x0, y0, tile, tile);
      // sub panels
      const split = rng();
      A.strokeStyle = 'rgba(0,0,0,0.45)';
      A.lineWidth = 2;
      B.strokeStyle = '#555';
      B.lineWidth = 2;
      const lines = [];
      if (split < 0.35) lines.push([x0 + tile / 2, y0 + 6, x0 + tile / 2, y0 + tile - 6]);
      else if (split < 0.6) lines.push([x0 + 6, y0 + tile / 2, x0 + tile - 6, y0 + tile / 2]);
      else if (split < 0.8) {
        lines.push([x0 + tile / 2, y0 + 6, x0 + tile / 2, y0 + tile - 6]);
        lines.push([x0 + 6, y0 + tile / 2, x0 + tile - 6, y0 + tile / 2]);
      } else {
        const inset = tile * 0.22;
        A.strokeRect(x0 + inset, y0 + inset, tile - inset * 2, tile - inset * 2);
        B.strokeRect(x0 + inset, y0 + inset, tile - inset * 2, tile - inset * 2);
      }
      for (const [a, b, c, d] of lines) {
        A.beginPath(); A.moveTo(a, b); A.lineTo(c, d); A.stroke();
        B.beginPath(); B.moveTo(a, b); B.lineTo(c, d); B.stroke();
      }
      // vent grilles
      if (rng() < 0.18) {
        const gx = x0 + tile * (0.15 + rng() * 0.45), gy = y0 + tile * (0.15 + rng() * 0.5);
        const vertical = rng() < 0.5;
        for (let k = 0; k < 7; k++) {
          A.fillStyle = 'rgba(0,0,0,0.5)';
          B.fillStyle = '#3a3a3a';
          if (vertical) { A.fillRect(gx + k * 7, gy, 3, 44); B.fillRect(gx + k * 7, gy, 3, 44); }
          else { A.fillRect(gx, gy + k * 7, 44, 3); B.fillRect(gx, gy + k * 7, 44, 3); }
        }
      }
      // rivets
      A.fillStyle = 'rgba(255,255,255,0.10)';
      B.fillStyle = '#b0b0b0';
      for (const [rx, ry] of [[8, 8], [tile - 8, 8], [8, tile - 8], [tile - 8, tile - 8]]) {
        A.beginPath(); A.arc(x0 + rx, y0 + ry, 2.4, 0, 6.3); A.fill();
        B.beginPath(); B.arc(x0 + rx, y0 + ry, 2.4, 0, 6.3); B.fill();
      }
      // scratches and wear
      for (let k = 0; k < 10; k++) {
        const sx = x0 + rng() * tile, sy = y0 + rng() * tile, a = rng() * Math.PI, l = 6 + rng() * 30;
        A.strokeStyle = `rgba(200,220,255,${0.025 + rng() * 0.04})`;
        A.lineWidth = 1;
        A.beginPath(); A.moveTo(sx, sy); A.lineTo(sx + Math.cos(a) * l, sy + Math.sin(a) * l); A.stroke();
      }
      void ring;
    }
  }
  // grime blotches
  for (let k = 0; k < 260; k++) {
    const x = rng() * PX, y = rng() * PX, r = 20 + rng() * 120;
    const g = A.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${0.05 + rng() * 0.08})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    A.fillStyle = g;
    A.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // tile grooves
  for (let i = 0; i <= 20; i++) {
    const p = i * tile;
    A.fillStyle = 'rgba(0,0,0,0.75)';
    A.fillRect(p - 2, 0, 4, PX); A.fillRect(0, p - 2, PX, 4);
    A.fillStyle = 'rgba(190,215,255,0.09)';
    A.fillRect(p + 2, 0, 1.5, PX); A.fillRect(0, p + 2, PX, 1.5);
    B.fillStyle = '#000';
    B.fillRect(p - 3, 0, 6, PX); B.fillRect(0, p - 3, PX, 6);
  }

  // --- territory tint: soft wash of the owner's color near each bunker (proposal V3) ---
  E.globalCompositeOperation = 'lighter';
  for (const b of scenario.bunkers) {
    const c = new THREE.Color(TEAMS[b.team].hex);
    const x = toPx(b.x), y = toPx(b.z), r = 15 * S;
    const g = E.createRadialGradient(x, y, r * 0.2, x, y, r);
    const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
    g.addColorStop(0, `rgba(${rgb},0.16)`);
    g.addColorStop(0.75, `rgba(${rgb},0.09)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    E.fillStyle = g;
    E.beginPath(); E.arc(x, y, r, 0, 6.3); E.fill();
    // dotted territory edge
    E.strokeStyle = `rgba(${rgb},0.28)`;
    E.lineWidth = 3;
    E.setLineDash([10, 14]);
    E.beginPath(); E.arc(x, y, r * 0.92, 0, 6.3); E.stroke();
    E.setLineDash([]);
  }

  // --- tactical grid (emissive, never blooms) ---
  for (let i = 0; i <= 40; i++) {
    const p = i * 5 * S;
    E.fillStyle = i % 2 === 0 ? PALETTE.gridMajor : PALETTE.grid;
    const w = i % 2 === 0 ? 2.5 : 1.5;
    E.fillRect(p - w / 2, 0, w, PX);
    E.fillRect(0, p - w / 2, PX, w);
  }
  // crosshair marks at grid intersections every 10 units
  E.fillStyle = 'rgba(150,225,255,0.35)';
  for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
    const x = i * tile, y = j * tile;
    E.fillRect(x - 9, y - 1.5, 18, 3);
    E.fillRect(x - 1.5, y - 9, 3, 18);
  }

  // --- ring watermarks: the unit each ring spawns, so the board teaches itself ---
  E.globalCompositeOperation = 'lighter';
  const ringSpawn = [0, 1, 2, 3];
  const lineCss = PALETTE.ringLine.map((h) => {
    const c = new THREE.Color(h);
    return `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
  });
  for (let r = 0; r < 4; r++) {
    const outer = halves[r], inner = r < 3 ? halves[r + 1] : 0;
    const mid = (outer + inner) / 2;
    // labels in the four corners of each ring band, reading toward the center
    const spots = r === 3 ? [[0, 12]] : [[-mid, mid], [mid, -mid], [-mid, -mid], [mid, mid]];
    for (const [wx, wz] of spots) {
      const x = toPx(wx), y = toPx(wz);
      E.save();
      E.translate(x, y);
      E.fillStyle = `rgba(${lineCss[r]},0.32)`;
      drawSilhouette(E, ringSpawn[r], 0, -26, 30);
      E.fill();
      E.strokeStyle = `rgba(${lineCss[r]},0.55)`;
      E.lineWidth = 2;
      E.stroke();
      E.font = '600 30px Rajdhani';
      E.textAlign = 'center';
      E.fillStyle = `rgba(${lineCss[r]},0.55)`;
      E.fillText(UNIT_PLURALS[ringSpawn[r]].toUpperCase(), 0, 34);
      E.font = '400 18px "Share Tech Mono"';
      E.fillStyle = `rgba(${lineCss[r]},0.35)`;
      E.fillText(`ZONE ${r + 1}`, 0, 58);
      E.restore();
    }
    // sparse watermark pattern of the spawn shape across the band
    for (let k = 0; k < 70; k++) {
      const wx = (rng() * 2 - 1) * outer, wz = (rng() * 2 - 1) * outer;
      if (ringOf(wx, wz) !== r) continue;
      E.fillStyle = 'rgba(255,255,255,0.035)';
      drawSilhouette(E, ringSpawn[r], toPx(wx), toPx(wz), 16, rng() * 6.28);
      E.fill();
    }
  }
  E.globalCompositeOperation = 'source-over';

  // --- fog of war: the far corner the player has never scouted ---
  if (scenario.fog) {
    const { x0, z0, x1, z1 } = scenario.fog;
    const px0 = toPx(x0), py0 = toPx(z0), px1 = toPx(x1), py1 = toPx(z1);
    const grad = A.createLinearGradient(px0, py0, px0 - 6 * S, py0 - 6 * S);
    void grad;
    A.save();
    A.fillStyle = 'rgba(2,4,8,0.62)';
    A.fillRect(px0, py0, px1 - px0, py1 - py0);
    A.restore();
    E.save();
    E.beginPath(); E.rect(px0, py0, px1 - px0, py1 - py0); E.clip();
    E.fillStyle = 'rgba(0,0,0,0.75)';
    E.fillRect(px0, py0, px1 - px0, py1 - py0);
    E.strokeStyle = 'rgba(120,200,255,0.05)';
    E.lineWidth = 2;
    for (let d = -PX; d < PX; d += 14) { E.beginPath(); E.moveTo(px0 + d, py0); E.lineTo(px0 + d + PX, py0 + PX); E.stroke(); }
    E.restore();
  }

  // --- scorch marks from earlier fights ---
  for (const s of scenario.scorches) {
    const x = toPx(s.x), y = toPx(s.z), r = s.r * S;
    const g = A.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.75)');
    g.addColorStop(0.6, 'rgba(5,5,8,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    A.fillStyle = g;
    A.beginPath(); A.arc(x, y, r, 0, 6.3); A.fill();
    if (s.crater) {
      E.strokeStyle = 'rgba(255,120,60,0.22)';
      E.lineWidth = 2;
      for (let k = 0; k < 9; k++) {
        const a = rng() * 6.28;
        E.beginPath(); E.moveTo(x + Math.cos(a) * r * 0.15, y + Math.sin(a) * r * 0.15);
        E.lineTo(x + Math.cos(a + 0.2) * r * 0.5, y + Math.sin(a + 0.2) * r * 0.5);
        E.lineTo(x + Math.cos(a - 0.1) * r * 0.75, y + Math.sin(a - 0.1) * r * 0.75);
        E.stroke();
      }
    }
  }

  const mk = (c, srgb) => {
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = maxAniso;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  };
  const mat = new THREE.MeshStandardMaterial({
    map: mk(albedo, true),
    bumpMap: mk(bump, false),
    bumpScale: 2.2,
    emissiveMap: mk(emis, true),
    emissive: new THREE.Color(1, 1, 1),
    emissiveIntensity: 1.0,
    metalness: 0.55,
    roughness: 0.62,
    envMapIntensity: 0.55,
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(MAP.size, MAP.size), mat);
  plate.rotation.x = -Math.PI / 2;
  plate.receiveShadow = true;

  const group = new THREE.Group();
  group.add(plate);
  group.add(buildBezel(maxAniso));
  return group;
}

// The table frame around the map, with coordinate labels and status lights.
function buildBezel(maxAniso) {
  const group = new THREE.Group();
  const W = 14, H = 2.2, half = MAP.half;
  const mat = new THREE.MeshStandardMaterial({ color: PALETTE.bezel, metalness: 0.85, roughness: 0.32, flatShading: true });
  const inner = new THREE.MeshStandardMaterial({ color: 0x0d1015, metalness: 0.7, roughness: 0.5 });
  // four sides, chamfered by using an extruded trapezoid profile
  const profile = new THREE.Shape([
    new THREE.Vector2(0, -6), new THREE.Vector2(0, 0.3), new THREE.Vector2(1.2, H), new THREE.Vector2(W, H), new THREE.Vector2(W + 1.5, 0.4), new THREE.Vector2(W + 1.5, -6),
  ]);
  for (let i = 0; i < 4; i++) {
    const len = MAP.size + (W + 1.5) * 2;
    const g = new THREE.ExtrudeGeometry(profile, { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2);
    // profile x goes outward from map edge
    const m = new THREE.Mesh(g, mat);
    m.position.set(half, 0, 0);
    const pivot = new THREE.Group();
    pivot.add(m);
    pivot.rotation.y = (i * Math.PI) / 2;
    m.castShadow = false;
    m.receiveShadow = true;
    group.add(pivot);
  }
  // recessed lip just inside the frame
  const lip = new THREE.Mesh(new THREE.BoxGeometry(MAP.size + 1, 0.6, MAP.size + 1), inner);
  lip.position.y = -0.31;
  group.add(lip);

  // label decal on the bezel top
  const PXB = 2048, size = MAP.size + W * 2 + 3;
  const c = document.createElement('canvas');
  c.width = PXB; c.height = PXB;
  const ctx = c.getContext('2d');
  const s = PXB / size;
  const tp = (w) => (w + size / 2) * s;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const letters = 'ABCDEFGHIJKLMNOPQRST';
  for (let i = 0; i < 20; i++) {
    const w = -95 + i * 10;
    ctx.font = '600 26px Rajdhani';
    ctx.fillStyle = 'rgba(130,215,255,0.85)';
    ctx.fillText(letters[i], tp(w), tp(half + 4.5));
    ctx.fillText(letters[i], tp(w), tp(-half - 4.5));
    ctx.fillText(String(i + 1).padStart(2, '0'), tp(-half - 4.5), tp(w));
    ctx.fillText(String(i + 1).padStart(2, '0'), tp(half + 4.5), tp(w));
  }
  // tick marks
  ctx.fillStyle = 'rgba(130,215,255,0.5)';
  for (let i = 0; i <= 40; i++) {
    const w = -100 + i * 5;
    const L = i % 2 === 0 ? 14 : 7;
    ctx.fillRect(tp(w) - 1, tp(half + 1.4), 2, L);
    ctx.fillRect(tp(w) - 1, tp(-half - 1.4) - L, 2, L);
    ctx.fillRect(tp(-half - 1.4) - L, tp(w) - 1, L, 2);
    ctx.fillRect(tp(half + 1.4), tp(w) - 1, L, 2);
  }
  // corner plates and status lights
  ctx.font = '400 20px "Share Tech Mono"';
  const corners = [[-1, -1, 'SECTOR NW'], [1, -1, 'SECTOR NE'], [-1, 1, 'SECTOR SW'], [1, 1, 'SECTOR SE']];
  for (const [sx, sz, label] of corners) {
    const x = tp(sx * (half + 8)), y = tp(sz * (half + 8));
    ctx.fillStyle = 'rgba(130,215,255,0.55)';
    ctx.fillText(label, x, y - 18);
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = k === 0 ? 'rgba(255,190,80,0.95)' : 'rgba(90,255,190,0.85)';
      ctx.beginPath(); ctx.arc(x - 24 + k * 16, y + 12, 4, 0, 6.3); ctx.fill();
    }
  }
  ctx.font = '600 30px Rajdhani';
  ctx.fillStyle = 'rgba(130,215,255,0.7)';
  ctx.fillText('ZONE CONTROL  //  TACTICAL TABLE 04', tp(0), tp(half + 10));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1.6, 1.6, 1.6) }),
  );
  decal.rotation.x = -Math.PI / 2;
  decal.position.y = H + 0.02;
  decal.renderOrder = 5;
  group.add(decal);

  // table body below and a floor far beneath, mostly lost in darkness
  const body = new THREE.Mesh(new THREE.BoxGeometry(size + 10, 30, size + 10), new THREE.MeshStandardMaterial({ color: 0x07090c, metalness: 0.6, roughness: 0.6 }));
  body.position.y = -21.5;
  group.add(body);
  return group;
}
