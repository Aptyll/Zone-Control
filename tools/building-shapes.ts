/*
 * Writes the shape of every building to a folder, for the Blender scripts that render the console pictures and the
 * profile pictures:
 *   npx tsx tools/building-shapes.ts <folder>
 * One file per building, ten 32-bit floats per corner: position, normal, color and surface kind (KIND in pieces.ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BufferGeometry } from 'three';
import { ST } from '../src/config';
import { eliteGeometry, bunkerGeometry } from '../src/render/three/arena/bunker';
import { PLANS, towerGeometry } from '../src/render/three/arena/buildings';
import { refine } from '../src/render/three/arena/closeup';
import { join as merge } from '../src/render/three/arena/pieces';
import { WATCHTOWER_RADIUS } from '../src/sim/map';

const folder = process.argv[2];
if (!folder) throw new Error('usage: npx tsx tools/building-shapes.ts <folder>');

/** A finished building, put together from the loose pieces of its plan. */
function whole(type: number, turn: Record<string, number> = {}): BufferGeometry {
  const { pieces, order } = PLANS[type];
  return merge(order.map(({ name, yaw = 0, x = 0 }) => pieces[name].make().rotateY(yaw + (turn[name] ?? 0)).translate(x, 0, 0)));
}

const shapes: Record<string, BufferGeometry> = {
  bunker: bunkerGeometry(),
  elite: merge([bunkerGeometry(), eliteGeometry()]),
  'elite-close': merge([bunkerGeometry(true), refine(eliteGeometry())]), // as seen from low down: bolted plates and a room behind the door
  depot: whole(ST.Depot),
  sensor: whole(ST.Sensor, { dish: -0.9 }),
  shield: whole(ST.Shield),
  turret: whole(ST.Turret, { gun: -0.75 }),
  watchtower: towerGeometry(WATCHTOWER_RADIUS),
};
mkdirSync(folder, { recursive: true });
for (const [name, g] of Object.entries(shapes)) {
  const [p, n, t] = ['position', 'normal', 'aTint'].map((a) => g.getAttribute(a));
  const out = new Float32Array(p.count * 10);
  for (let i = 0; i < p.count; i++) out.set([p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), t.getX(i), t.getY(i), t.getZ(i), t.getW(i)], i * 10);
  writeFileSync(join(folder, `${name}.f32`), out);
  console.log(name, p.count / 3, 'triangles');
}
