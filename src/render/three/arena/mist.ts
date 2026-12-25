import { Color, Mesh, ShaderMaterial, Shape, ShapeGeometry, Path } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP, SIGHT_BLOCK } from '../../../config';
import { ARENA } from './style';

const M = ARENA.mist;
const f = (v: number) => v.toFixed(4);

/** A square frame around the middle of the board, `y` above the floor, just wide enough for the bank. */
function frame(y: number): ShapeGeometry {
  const out = SIGHT_BLOCK.half + M.outward * 2.4;
  const inn = SIGHT_BLOCK.half - M.inward * 2.4;
  const box = (p: Path, r: number) => p.moveTo(-r, -r).lineTo(r, -r).lineTo(r, r).lineTo(-r, r).closePath();
  const s = new Shape();
  box(s, out);
  const hole = new Path();
  box(hole, inn);
  s.holes.push(hole);
  return new ShapeGeometry(s).rotateX(-Math.PI / 2).translate(MAP.size / 2, y, MAP.size / 2);
}

/**
 * The mist around the center zone: one unbroken bank on the exact line nobody can see across (SIGHT_BLOCK). It is a few
 * thin sheets above each other that the figures stick out of, so an army wades through it and is never painted over.
 */
export class Mist {
  readonly mesh: Mesh;
  private time = { value: 0 };

  constructor() {
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: this.time, uColor: { value: new Color(M.color) } },
      vertexShader: /* glsl */ `
        varying vec3 vP;
        void main() {
          vP = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vP;
        uniform float uTime;
        uniform vec3 uColor;
        float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p) {
          vec2 i = floor(p), a = p - i;
          a = a * a * (3.0 - 2.0 * a);
          return mix(mix(h(i), h(i + vec2(1.0, 0.0)), a.x), mix(h(i + vec2(0.0, 1.0)), h(i + 1.0), a.x), a.y);
        }
        void main() {
          vec2 p = vP.xz - ${f(MAP.size / 2)};
          // distance to the line, below zero inside, with rounded corners
          vec2 q = abs(p) - ${f(SIGHT_BLOCK.half - M.corner)};
          float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - ${f(M.corner)};
          vec2 w = vP.xz / ${f(M.swell)} + vP.y * 0.35;
          float slow = n(w + uTime * vec2(0.05, 0.03)) * 0.65 + n(w * 2.3 - uTime * vec2(0.06, 0.09)) * 0.35;
          d += (slow - 0.5) * ${f(M.sway)};
          float s = d / (d > 0.0 ? ${f(M.outward)} : ${f(M.inward)});
          float a = exp(-s * s) * mix(${f(M.thin)}, 1.0, smoothstep(0.2, 0.8, slow)) * ${f(M.alpha)};
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(mergeGeometries(M.sheets.map(frame)), mat);
    this.mesh.renderOrder = M.order;
    this.mesh.frustumCulled = false;
  }

  draw(time: number, on: boolean): void {
    this.time.value = time % 3600;
    this.mesh.visible = on;
  }
}
