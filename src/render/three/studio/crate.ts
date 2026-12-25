import { BoxGeometry, DataTexture, Matrix4, PlaneGeometry, type BufferGeometry, type Scene } from 'three';
import { KIND, PieceLayer, join, part, pieceMaterial, plan, plate, profile, regular, white } from '../arena/pieces';
import { ARENA } from '../arena/style';

const B = ARENA.building;

/** Half the width, the height and half the depth, in world units. The middle of its floor is the origin and the ramp faces the camera. */
export const CRATE = { x: 1.75, y: 2.6, z: 1.95 } as const;
const { x: X, y: Y, z: Z } = CRATE;
const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);

/** Walls, roof and floor of a container that is open toward the camera. */
function shell(): BufferGeometry {
  const parts = [
    part(plan(plate(X + 0.12, -Z - 0.1, Z, 0.2), 0.14), KIND.Plain, B.trim),
    part(plan(plate(X, -Z, Z, 0.22), 0.24), KIND.Plain, B.shell, [0, Y - 0.24, 0]),
    part(plan(plate(X - 0.42, -Z + 0.42, Z - 0.42, 0.3), 0.05, 0.02), KIND.Plain, B.trim, [0, Y - 0.02, 0]),
    // a sign on the roof like the one on the door, between two plates
    part(plan(regular(4, 0.42, Math.PI / 2), 0.05, 0.02), KIND.Plain, B.pale, [0, Y + 0.02, 0]),
    part(plan(regular(4, 0.3, Math.PI / 2), 0.05, 0.02), KIND.Paint, white, [0, Y + 0.05, 0]),
    part(box(2 * X - 0.3, Y - 0.3, 0.16), KIND.Plain, B.shell, [0, Y / 2, -Z + 0.1]),
    // the dark inside, with a dim lamp along the ceiling
    part(new PlaneGeometry(2 * X - 0.4, 2 * Z - 0.3).rotateX(-Math.PI / 2), KIND.Plain, B.deckDark, [0, 0.145, 0]),
    part(new PlaneGeometry(2 * X - 0.4, Y - 0.3), KIND.Plain, B.deckDark, [0, Y / 2, -Z + 0.19]),
    part(box(1.5, 0.03, 0.12), KIND.Light, '#8fa3bb', [0, Y - 0.26, 0.9]),
    // the beam over the door, with a line in the player's color
    part(profile([[Z - 0.12, Y - 0.34], [Z - 0.12, Y + 0.02], [Z + 0.02, Y + 0.02], [Z + 0.15, Y - 0.11], [Z + 0.15, Y - 0.34]], 2 * X + 0.06, 0.03), KIND.Plain, B.shell),
    part(box(2.1, 0.09, 0.02), KIND.Plain, B.trim, [0, Y - 0.2, Z + 0.185]),
    part(box(2.0, 0.03, 0.02), KIND.TeamLight, white, [0, Y - 0.2, Z + 0.195]),
  ];
  for (const s of [-1, 1]) {
    const wall = [[-Z, 0.1], [-Z, Y - 0.2], [-Z + 0.2, Y], [Z - 0.05, Y], [Z - 0.05, 0.1]];
    parts.push(
      part(profile(wall, 0.2, 0.04), KIND.Plain, B.shell, [s * (X - 0.1), 0, 0]),
      part(box(0.02, Y - 0.4, 2 * Z - 0.4), KIND.Plain, B.deckDark, [s * (X - 0.21), Y / 2, 0]),
      part(plan([[s * 0.62, -1.05], [s * (X - 0.62), -1.05], [s * (X - 0.62), 1.05], [s * 0.62, 1.05], [s * 0.36, 0.7], [s * 0.7, 0], [s * 0.36, -0.7]], 0.05, 0.02), KIND.Plain, B.deck, [0, Y + 0.01, 0]),
      part(profile([[-Z + 0.45, 0.6], [-Z + 0.45, Y - 0.75], [-Z + 0.75, Y - 0.45], [Z - 0.55, Y - 0.45], [Z - 0.55, 0.6]], 0.05, 0.015), KIND.Plain, B.deck, [s * (X + 0.01), 0, 0]),
      part(profile([[-Z + 0.6, 0.72], [-Z + 0.6, 0.84], [Z - 0.7, 0.84], [Z - 0.7, 0.72]], 0.05, 0.01), KIND.Paint, white, [s * (X + 0.03), 0, 0]),
      // a post beside the door, with a pale edge, a foot and a bracket under the beam
      part(plan(plate(0.14, -0.14, 0.12, 0.05), Y - 0.3, 0.02), KIND.Plain, B.shell, [s * (X - 0.11), 0.1, Z + 0.02]),
      part(box(0.035, Y - 0.75, 0.02), KIND.Plain, B.pale, [s * (X - 0.11), Y / 2 + 0.02, Z + 0.145]),
      part(plan(plate(0.22, -0.2, 0.2, 0.08), 0.24, 0.03), KIND.Plain, B.trim, [s * (X - 0.08), 0, Z + 0.02]),
      part(box(0.34, 0.1, 0.04), KIND.Plain, B.pale, [s * (X - 0.2), Y - 0.2, Z + 0.17]),
    );
    for (const z of [-1.2, 0, 1.2]) parts.push(part(box(0.1, Y - 0.15, 0.2), KIND.Plain, B.trim, [s * (X + 0.05), Y / 2, z]));
    for (const z of [-Z + 0.3, Z - 0.34]) parts.push(part(plan(plate(0.16, -0.16, 0.16, 0.05), 0.14, 0.03), KIND.Plain, B.pale, [s * (X - 0.24), Y - 0.02, z]));
  }
  return join(parts);
}

/** Its front wall, standing on the hinge at the origin. */
function ramp(): BufferGeometry {
  const w = X - 0.26;
  const h = Y - 0.42;
  const mid = -h / 2;
  // drawn lying down with its outside up, then stood upright. `y` is how far in front of the hinge a layer starts.
  const layer = (outline: number[][], y: number, thick: number) => plan(outline, thick, Math.min(0.03, thick / 3)).translate(0, y, 0).rotateX(Math.PI / 2);
  const diamond = (r: number) => [[0, mid - r], [r, mid], [0, mid + r], [-r, mid]];
  const parts = [
    part(layer(plate(w, -h, 0, 0.12), 0, 0.12), KIND.Plain, B.shell),
    part(layer(plate(w - 0.12, -h + 0.12, -0.12, 0.2), 0.11, 0.03), KIND.Plain, B.trim),
    part(layer(diamond(0.46), 0.12, 0.07), KIND.Plain, B.pale),
    part(layer(diamond(0.35), 0.16, 0.05), KIND.Plain, B.trim),
    part(layer(diamond(0.23), 0.18, 0.05), KIND.Paint),
  ];
  const a = w - 0.2;
  const turned = (s: number, outline: number[][]) => (s > 0 ? outline : outline.reverse());
  for (const s of [-1, 1]) {
    const y = (v: number) => mid + s * v;
    // two plates that leave room for the diamond, each with a cut corner and two bolts
    parts.push(part(layer(turned(s, [[-a, y(0.16)], [-0.5, y(0.16)], [0, y(0.66)], [0.5, y(0.16)], [a, y(0.16)], [a, y(h / 2 - 0.36)], [a - 0.18, y(h / 2 - 0.18)], [-a + 0.18, y(h / 2 - 0.18)], [-a, y(h / 2 - 0.36)]]), 0.12, 0.06), KIND.Plain, B.deck));
    for (const x of [-a + 0.34, a - 0.34]) parts.push(part(layer(regular(6, 0.045).map(([u, v]) => [x + u, y(h / 2 - 0.34) + v]), 0.17, 0.03), KIND.Plain, B.pale));
    // a band in the player's color on both sides of the diamond
    parts.push(part(layer(plate(1, -0.05, 0.05, 0.001).map(([u, v]) => [s * (0.53 + a) / 2 + (u * (a - 0.53)) / 2, mid + v]), 0.12, 0.05), KIND.Paint));
    parts.push(part(box(0.5, 0.12, 0.16), KIND.Plain, B.trim, [s * 0.85, 0.02, 0.06]));
  }
  // steps on the inside, where soldiers walk down
  for (let k = 1; k < 7; k++) parts.push(part(box(2 * w - 0.4, 0.05, 0.03), KIND.Plain, B.pale, [0, (h * k) / 7, -0.015]));
  return join(parts);
}

/** The crate that items come in: it drops from above, and its front falls open as a ramp. */
export class Crate {
  private readonly mat = pieceMaterial(new DataTexture(new Uint8Array(4), 1, 1));
  private readonly parts = [new PieceLayer(shell(), this.mat, 1), new PieceLayer(ramp(), this.mat, 1)];
  private readonly m = new Matrix4();

  constructor(scene: Scene) {
    scene.add(...this.parts.map((p) => p.mesh));
  }

  /** `open` is 0 with the ramp up and 1 with the ramp on the floor. Nothing is drawn without `at`. */
  draw(at: { x: number; y: number; z: number; open: number } | undefined, color: readonly number[]): void {
    const [body, front] = this.parts;
    for (const p of this.parts) p.begin();
    if (at) {
      body.place(this.m.makeTranslation(at.x, at.y, at.z), color, 1);
      front.place(this.m.makeRotationX(at.open * FALL).setPosition(at.x, at.y + 0.12, at.z + Z), color, 1);
    }
    for (const p of this.parts) p.end();
  }
}

/** How far the ramp turns until its end lies on the floor, in radians. */
const FALL = Math.PI / 2 + Math.asin(0.12 / (Y - 0.42));
