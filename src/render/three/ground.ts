import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector4, type Texture } from 'three';
import { MAP } from '../../config';
import { GROUND } from '../palette';
import { STYLE3D } from './style';

/**
 * The board: ring fills, grid, glowing ring borders and painted ring labels, all computed
 * in one shader on one quad. `labels` is a map-sized texture with the label text.
 */
export function createGround(labels: Texture): { mesh: Mesh; setPixelSize: (worldUnitsPerPixel: number) => void } {
  const size = MAP.size;
  const mat = new ShaderMaterial({
    uniforms: {
      uVoid: { value: new Color(GROUND.void) },
      uRing: { value: GROUND.ring.map((c) => new Color(c).multiplyScalar(STYLE3D.groundBrightness)) },
      uLine: { value: GROUND.ringLine.map((c) => new Color(c)) },
      uHalf: { value: new Vector4(...MAP.ringOuterHalf) },
      uGrid: { value: new Vector4(160 / 255, 200 / 255, 1, 0.045) },
      uSize: { value: size },
      uPx: { value: 0.07 },
      uFacet: { value: STYLE3D.groundFacet },
      uFacetSize: { value: STYLE3D.groundFacetSize },
      uLabels: { value: labels },
    },
    vertexShader: /* glsl */ `
      varying vec2 vW;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uVoid;
      uniform vec3 uRing[4];
      uniform vec3 uLine[4];
      uniform vec4 uHalf;
      uniform vec4 uGrid;
      uniform float uSize;
      uniform float uPx;
      uniform float uFacet;
      uniform float uFacetSize;
      uniform sampler2D uLabels;
      varying vec2 vW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        float c = uSize * 0.5;
        vec2 q = vW - c;
        float d = max(abs(q.x), abs(q.y));
        vec3 col = uVoid;
        float halfs[4];
        halfs[0] = uHalf.x; halfs[1] = uHalf.y; halfs[2] = uHalf.z; halfs[3] = uHalf.w;
        for (int i = 0; i < 4; i++) if (d <= halfs[i]) col = uRing[i];
        if (d <= halfs[0]) {
          // large flat triangles give the board a low-poly feel without any relief
          vec2 cell = vW / uFacetSize;
          vec2 f = fract(cell);
          float tri = f.x + f.y > 1.0 ? 1.0 : 0.0;
          col *= 1.0 + (hash(floor(cell) + tri * 17.0) - 0.5) * 2.0 * uFacet * 4.0;
          // grid every 10 world units, one pixel wide
          vec2 g = abs(fract(vW / 10.0 + 0.5) - 0.5) * 10.0;
          float line = 1.0 - smoothstep(uPx * 0.5, uPx * 1.5, min(g.x, g.y));
          col = mix(col, uGrid.rgb, uGrid.a * 1.6 * line);
          vec4 t = texture2D(uLabels, vec2(vW.x / uSize, 1.0 - vW.y / uSize));
          col = mix(col, t.rgb, t.a);
        }
        for (int i = 0; i < 4; i++) {
          float e = abs(d - halfs[i]);
          float wide = max(2.0 * uPx, 0.45);
          float thin = max(0.5 * uPx, 0.06);
          col = mix(col, uLine[i], 0.12 * (1.0 - smoothstep(wide, wide + uPx, e)));
          col = mix(col, uLine[i], 0.7 * (1.0 - smoothstep(thin, thin + uPx, e)));
        }
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(size * 4, size * 4), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(size / 2, 0, size / 2);
  mesh.frustumCulled = false;
  return { mesh, setPixelSize: (px) => (mat.uniforms.uPx.value = px) };
}
