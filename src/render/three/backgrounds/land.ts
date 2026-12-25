import { BufferAttribute, BufferGeometry, Mesh, type ShaderMaterial } from 'three';

/** Hills around 0 that never repeat, from -1 to 1. */
export function hills(x: number, z: number, seed: number): number {
  const turn = (i: number, j: number): number => {
    const s = Math.sin(i * 127.1 + j * 311.7 + seed * 17.3) * 43758.5453;
    return (s - Math.floor(s)) * Math.PI * 2;
  };
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [f, g] = [x - i, z - j];
  const at = (a: number, b: number) => Math.cos(turn(i + a, j + b)) * (f - a) + Math.sin(turn(i + a, j + b)) * (g - b);
  const smooth = (v: number) => v * v * v * (v * (v * 6 - 15) + 10);
  const [u, w] = [smooth(f), smooth(g)];
  return 1.5 * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - w) + (at(0, 1) * (1 - u) + at(1, 1) * u) * w);
}

/** Sharp ridges with smaller ones on their slopes, from 0 to about 1. */
export function ridges(x: number, z: number, seed: number, steps = 5): number {
  let [sum, size, k, before] = [0, 1, 0.5, 1];
  for (let o = 0; o < steps; o++) {
    const r = (1 - Math.abs(hills(x * size + o * 7.3, z * size - o * 3.1, seed + o))) ** 2;
    sum += k * r * before; // rough where it is high, smooth in the valleys
    before = r;
    k *= 0.5;
    size *= 2.07;
  }
  return sum;
}

/**
 * Ground around the middle of the board from one distance to another, finer near the board. `height` gets a place as
 * the angle from the front and the distance, and as x and z with the front at -z. The mesh belongs into `kit.room`.
 */
export function land(material: ShaderMaterial, from: number, to: number, around: number, out: number, height: (angle: number, r: number, x: number, z: number) => number): Mesh {
  const position = new Float32Array((around + 1) * (out + 1) * 3);
  const index: number[] = [];
  for (let j = 0, o = 0; j <= out; j++) {
    const r = from * (to / from) ** (j / out);
    for (let i = 0; i <= around; i++, o += 3) {
      const a = (i / around) * Math.PI * 2 - Math.PI; // the seam is behind the camera
      const [x, z] = [-Math.sin(a) * r, -Math.cos(a) * r];
      position.set([x, height(a, r, x, z), z], o);
      if (i === around || j === out) continue;
      const v = j * (around + 1) + i;
      index.push(v, v + around + 1, v + 1, v + 1, v + around + 1, v + around + 2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('tone', new BufferAttribute(new Float32Array(position.length / 3).fill(1), 1));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = new Mesh(g, material);
  m.frustumCulled = false;
  m.renderOrder = 10;
  return m;
}
