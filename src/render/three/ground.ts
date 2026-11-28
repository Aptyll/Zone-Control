import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector4, type Texture } from 'three';
import { MAP, TILE } from '../../config';
import { RING_HALF } from '../../sim/map';
import { GROUND } from '../palette';
import { STYLE3D } from './style';

/**
 * The board: a grid of raised tiles separated by grooves, colored by ring, with glowing ring
 * borders and recessed corner bays. All computed in one shader on one quad, from the same
 * map constants the simulation uses (MAP.tiles, MAP.bayTiles, TILE, RING_HALF).
 *
 * `paint` is a map-sized texture drawn by the Canvas 2D renderer: ring labels and the bay
 * artwork. Reusing it keeps both renderers showing the same markings.
 */
export function createGround(paint: Texture): { mesh: Mesh; setPixelSize: (worldUnitsPerPixel: number) => void } {
  const size = MAP.size;
  const g = STYLE3D.ground;
  const mat = new ShaderMaterial({
    uniforms: {
      uVoid: { value: new Color(GROUND.void) },
      uBayFloor: { value: new Color(GROUND.bay) },
      uRing: { value: GROUND.ring.map((c) => new Color(c).multiplyScalar(g.brightness)) },
      uLine: { value: GROUND.ringLine.map((c) => new Color(c)) },
      uHalf: { value: new Vector4(...RING_HALF) },
      uGrid: { value: new Vector4(160 / 255, 200 / 255, 1, g.subGridAlpha) },
      uSize: { value: size },
      uTile: { value: TILE },
      uTiles: { value: MAP.tiles },
      uBay: { value: MAP.bayTiles },
      uPx: { value: 0.07 },
      uGroove: { value: new Vector4(g.grooveWidth, g.grooveShade, g.bevelWidth, g.bevelStrength) },
      uVary: { value: g.tileVariation },
      uPaint: { value: paint },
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
      uniform vec3 uBayFloor;
      uniform vec3 uRing[4];
      uniform vec3 uLine[4];
      uniform vec4 uHalf;
      uniform vec4 uGrid;
      uniform float uSize;
      uniform float uTile;
      uniform float uTiles;
      uniform float uBay;
      uniform float uPx;
      uniform vec4 uGroove;
      uniform float uVary;
      uniform sampler2D uPaint;
      varying vec2 vW;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 col = uVoid;
        bool onMap = vW.x >= 0.0 && vW.y >= 0.0 && vW.x <= uSize && vW.y <= uSize;
        float halfs[4];
        halfs[0] = uHalf.x; halfs[1] = uHalf.y; halfs[2] = uHalf.z; halfs[3] = uHalf.w;
        vec2 q = vW - uSize * 0.5;
        float d = max(abs(q.x), abs(q.y));
        bool bay = false;
        if (onMap) {
          vec2 cell = min(floor(vW / uTile), vec2(uTiles - 1.0));
          vec2 f = vW - cell * uTile;            // position inside the tile, world units
          vec2 e2 = min(f, uTile - f);           // distance to the tile's edges
          float e = min(e2.x, e2.y);
          vec2 far = uTiles - 1.0 - cell;
          bay = (cell.x < uBay || far.x < uBay) && (cell.y < uBay || far.y < uBay);
          float ring = min(min(cell.x, cell.y), min(far.x, far.y));
          for (int i = 0; i < 4; i++) if (float(i) == ring) col = uRing[i];
          vec4 t = texture2D(uPaint, vec2(vW.x / uSize, 1.0 - vW.y / uSize));
          if (bay) {
            // a bay is a pit cut out of the board: painted floor, shaded by its walls
            col = mix(uBayFloor, t.rgb, t.a);
            col *= mix(0.35, 1.0, smoothstep(0.0, uTile * 0.22, e));
          } else {
            col *= 1.0 + (hash(cell) - 0.5) * 2.0 * uVary;
            // faint sub grid, five cells per tile
            float sub = uTile / 5.0;
            vec2 sg = abs(fract(vW / sub + 0.5) - 0.5) * sub;
            float line = 1.0 - smoothstep(uPx * 0.5, uPx * 1.5, min(sg.x, sg.y));
            col = mix(col, uGrid.rgb, uGrid.a * line);
            col = mix(col, t.rgb, t.a);
            // bevel: the rim facing the light is brighter, the opposite rim darker
            float gw = max(uGroove.x, uPx);
            float bw = uGroove.z;
            float rim = 1.0 - smoothstep(gw, gw + bw, e);
            float lit = (f.x < uTile - f.x ? 1.0 : -1.0) * step(e2.x, e2.y) + (f.y > uTile - f.y ? 1.0 : -1.0) * step(e2.y, e2.x);
            col *= 1.0 + rim * lit * uGroove.w;
            // groove between tiles
            float groove = 1.0 - smoothstep(gw - uPx, gw, e);
            col = mix(col, col * uGroove.y, groove);
          }
        }
        if (!bay) {
          for (int i = 0; i < 4; i++) {
            float e = abs(d - halfs[i]);
            float wide = max(2.0 * uPx, 0.55);
            float thin = max(0.5 * uPx, 0.09);
            col = mix(col, uLine[i], 0.14 * (1.0 - smoothstep(wide, wide + uPx, e)));
            col = mix(col, uLine[i], 0.75 * (1.0 - smoothstep(thin, thin + uPx, e)));
          }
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
