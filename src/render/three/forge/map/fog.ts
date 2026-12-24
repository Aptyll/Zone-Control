import { Color, ShaderMaterial } from 'three';
import { MAP } from '../../../../config';
import { FOG_VIEW } from '../../../palette';

export interface FogLook {
  color: string;
  explored: number;
  unexplored: number;
  spill: number;
}

/**
 * Fog of war for the three.js boards. Same data as the default sheet, but sampled with a smooth curve
 * so the grid steps melt away, and carried a little way past the board's edge so the land around a dark
 * corner is dark too.
 */
export function createForgeFog(f: FogLook): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { uFog: { value: null }, uColor: { value: new Color(f.color) } },
    vertexShader: /* glsl */ `
      varying vec2 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uFog;
      uniform vec3 uColor;
      varying vec2 vW;
      const float N = ${(MAP.size / MAP.fogCell).toFixed(1)};
      float read(vec2 cell) {
        vec2 uv = clamp(cell / N, 0.5 / N, 1.0 - 0.5 / N);
        return texture2D(uFog, vec2(uv.x, 1.0 - uv.y)).a;
      }
      // cubic smoothing between the coarse fog cells, in four reads
      float smoothFog(vec2 cell) {
        cell -= 0.5;
        vec2 i = floor(cell), f = cell - i;
        vec2 f2 = f * f, f3 = f2 * f;
        vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0;
        vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
        vec2 w3 = f3 / 6.0;
        vec2 g0 = w0 + w1, g1 = 1.0 - g0;
        vec2 a = i - 0.5 + w1 / g0, b = i + 1.5 + w3 / g1;
        return (read(a) * g0.x + read(vec2(b.x, a.y)) * g1.x) * g0.y + (read(vec2(a.x, b.y)) * g0.x + read(b) * g1.x) * g1.y;
      }
      void main() {
        const float SEEN = ${(FOG_VIEW.explored / 255).toFixed(4)}, NEVER = ${(FOG_VIEW.unexplored / 255).toFixed(4)};
        float a = smoothFog(vW / ${MAP.fogCell.toFixed(1)});
        float o = a < SEEN ? a / SEEN * ${f.explored.toFixed(3)} : mix(${f.explored.toFixed(3)}, ${f.unexplored.toFixed(3)}, clamp((a - SEEN) / (NEVER - SEEN), 0.0, 1.0));
        vec2 e = max(max(-vW, vW - ${MAP.size.toFixed(1)}), 0.0);
        o = mix(o, ${(f.explored * 0.75).toFixed(3)}, smoothstep(0.0, ${f.spill.toFixed(1)}, length(e)));
        gl_FragColor = vec4(uColor, o);
        #include <colorspace_fragment>
        // a grain finer than one color step keeps the dark from banding and picking up tints
        gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / (255.0 * max(o, 0.1));
      }`,
  });
}
