import { AdditiveBlending, BoxGeometry, CanvasTexture, Color, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, SRGBColorSpace, Shape, type BufferGeometry, type Material } from 'three';
import { LOOK } from './style';
import { drawSymbol } from './symbols';

/** Hangar, 6 by 6 world units like the game's bunker. +z is the open front and faces the camera. */
const B = LOOK.bunker;

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const poly = (p: number[][]) => {
  const s = new Shape();
  p.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  return s;
};
/** Extrudes a side profile given as (z, y) points, centered on x = 0. */
function sideExtrude(p: number[][], width: number, bevel = 0.07): BufferGeometry {
  const g = new ExtrudeGeometry(poly(p.map(([z, y]) => [-z, y])), { depth: width - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}
/** Extrudes a plan outline given as (x, z) points upward from y = 0. */
function planExtrude(p: number[][], h: number, bevel = 0.06): BufferGeometry {
  const g = new ExtrudeGeometry(poly(p.map(([x, z]) => [x, -z])), { depth: h - 2 * bevel, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
  g.translate(0, 0, bevel);
  g.rotateX(-Math.PI / 2);
  return g;
}

const wall = sideExtrude([[-3, 0], [-3, 1.7], [-2.3, 2.75], [0.5, 2.95], [1.25, 2.7], [3.15, 0.75], [3.3, 0]], 0.75);
const rear = sideExtrude([[-3.05, 0], [-3.05, 1.6], [-2.35, 2.7], [-1.6, 2.8], [-1.6, 0]], 5);
const plinth = planExtrude([[-3.35, -3.0], [-2.95, -3.4], [2.95, -3.4], [3.35, -3.0], [3.35, 3.2], [3.05, 3.5], [-3.05, 3.5], [-3.35, 3.2]], 0.16, 0.05);
const roofBase = planExtrude([[-3.05, -1.9], [-2.5, -2.45], [2.5, -2.45], [3.05, -1.9], [3.05, 0.75], [2.5, 1.3], [-2.5, 1.3], [-3.05, 0.75]], 0.36, 0.08);
const roofTop = planExtrude([[-2.75, -1.75], [-2.35, -2.15], [2.35, -2.15], [2.75, -1.75], [2.75, 0.6], [2.35, 1.0], [-2.35, 1.0], [-2.75, 0.6]], 0.16, 0.05);
const rampGeo = sideExtrude([[3.3, 0], [3.3, 0.14], [4.35, 0.02], [4.35, 0]], 4.5, 0.02);
const strip = new BoxGeometry(0.07, 0.05, 1);

const shell = new MeshStandardMaterial({ color: B.shell, roughness: 0.42, metalness: 0.35 });
const trim = new MeshStandardMaterial({ color: B.trim, roughness: 0.5, metalness: 0.3 });
const deckTex = canvas(256, 384, (g) => {
  // dark under the roof (top), lighter toward the exit, with arrows that lead out
  const l = g.createLinearGradient(0, 0, 0, 384);
  l.addColorStop(0, '#0c0e11'); l.addColorStop(0.42, '#14171b'); l.addColorStop(0.7, '#4a515b'); l.addColorStop(1, '#79828e');
  g.fillStyle = l;
  g.fillRect(0, 0, 256, 384);
  g.fillStyle = 'rgba(10,12,15,.5)';
  g.fillRect(44, 0, 3, 384);
  g.fillRect(209, 0, 3, 384);
});
const spillTex = canvas(256, 256, (g) => {
  const id = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const t = y / 255;
    const half = 0.52 + 0.4 * t;
    const u = Math.abs(x / 127.5 - 1) / half;
    const a = Math.max(0, 1 - t) ** 1.8 * Math.max(0, 1 - u * u) ** 1.2;
    id.data.set([255, 255, 255, a * 255], (y * 256 + x) * 4);
  }
  g.putImageData(id, 0, 0);
});
const laneTex = canvas(256, 512, (g) => {
  // chevrons that step away from the door and fade
  g.lineWidth = 15;
  g.lineJoin = 'miter';
  for (let i = 0; i < 4; i++) {
    g.strokeStyle = `rgba(255,255,255,${0.95 - i * 0.24})`;
    const y = 30 + i * 112;
    g.beginPath(); g.moveTo(64, y); g.lineTo(128, y + 50); g.lineTo(192, y); g.stroke();
  }
});
const aoTex = canvas(256, 256, (g) => {
  g.filter = 'blur(18px)';
  g.fillStyle = '#000';
  g.fillRect(52, 52, 152, 152);
});
const roofTex = [0, 1, 2, 3].map((k) => canvas(512, 512, (g) => {
  g.fillStyle = g.strokeStyle = '#fff';
  drawSymbol(g, k, 512);
}));

function flat(w: number, d: number, m: Material, x: number, y: number, z: number): Mesh {
  const g = new Mesh(new PlaneGeometry(w, d), m);
  g.rotation.x = -Math.PI / 2;
  g.position.set(x, y, z);
  return g;
}

export function createBunker(unit: number, team: Color, lit: boolean): Group {
  const g = new Group();
  const put = (geo: BufferGeometry, m: Material, x = 0, y = 0, z = 0) => {
    const o = new Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
    return o;
  };
  const light = new Color(B.light);
  const paint = new MeshStandardMaterial({ color: team.clone().multiplyScalar(B.roofGain), roughness: 0.45, metalness: 0.1 });

  const ao = flat(11.4, 11.4, new MeshBasicMaterial({ map: aoTex, transparent: true, opacity: 0.75, depthWrite: false }), 0, 0.015, 0.1);
  ao.userData.floorOnly = true;
  g.add(ao);
  put(plinth, trim);
  put(wall, shell, -2.68);
  put(wall, shell, 2.68);
  put(rear, shell);
  const roof = new Group();
  roof.position.y = 2.86;
  roof.rotation.x = -0.035;
  const add = (geo: BufferGeometry, m: Material, y: number) => {
    const o = new Mesh(geo, m);
    o.position.y = y;
    o.castShadow = o.receiveShadow = true;
    roof.add(o);
  };
  add(roofBase, trim, 0);
  add(roofTop, paint, 0.32);
  const icon = flat(2.95, 2.95, new MeshStandardMaterial({ map: roofTex[unit], color: '#0b0e13', transparent: true, roughness: 0.6, depthWrite: false }), 0, 0.5, -0.57);
  icon.receiveShadow = true;
  roof.add(icon);
  // slim vents either side of the symbol break up the painted panel
  for (const s of [-1, 1]) {
    for (const [dx, d] of [[1.95, 1.9], [2.2, 1.5]]) {
      const v = new Mesh(new BoxGeometry(0.09, 0.03, d), trim);
      v.position.set(s * dx, 0.485, -0.57);
      roof.add(v);
    }
  }
  g.add(roof);

  // the deck under the open front: a lit strip that runs out of the hangar
  const deck = flat(4.6, 5, new MeshStandardMaterial({ color: B.deck, map: deckTex, emissive: light, emissiveMap: deckTex, emissiveIntensity: 0.05, roughness: 0.55 }), 0, 0.18, 0.95);
  deck.receiveShadow = true;
  g.add(deck);
  // ramp from the deck down to the floor
  const ramp = new Mesh(rampGeo, new MeshStandardMaterial({ color: '#4b525c', roughness: 0.5, metalness: 0.2 }));
  ramp.receiveShadow = true;
  g.add(ramp);
  // light lines along the inside of both walls and under the roof lip
  const glow = new MeshBasicMaterial({ color: light.clone().multiplyScalar(0.85) });
  for (const s of [-1, 1]) {
    const l = new Mesh(strip, glow);
    l.scale.z = 4.4;
    l.position.set(s * 2.24, 0.22, 1.1);
    g.add(l);
    // team line down each front arm
    const t = new Mesh(new BoxGeometry(0.16, 0.05, 2.5), new MeshBasicMaterial({ color: team.clone().multiplyScalar(0.75) }));
    t.position.set(s * 2.68, 1.8, 2.24);
    t.rotation.x = Math.atan2(1.95, 1.9);
    g.add(t);
  }
  const lip = new Mesh(new BoxGeometry(4.3, 0.06, 0.06), glow);
  lip.position.set(0, 2.86, 1.36);
  g.add(lip);
  const spill = flat(8, 5, new MeshBasicMaterial({ map: spillTex, color: light, transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false }), 0, 0.02, 6.2);
  const deckLane = flat(1.7, 2.6, new MeshBasicMaterial({ map: laneTex, color: team, transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide }), 0, 0.2, 2.35);
  const lane = flat(2.4, 4.8, deckLane.material as MeshBasicMaterial, 0, 0.03, 7.0);
  spill.userData.floorOnly = lane.userData.floorOnly = true;
  g.add(spill, lane, deckLane);
  if (lit) {
    const p = new PointLight(light, 7, 9, 1.6);
    p.position.set(0, 2.3, 0.2);
    g.add(p);
  }
  return g;
}
