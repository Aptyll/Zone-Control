import { Color, ShaderMaterial } from 'three';
import { MAP } from '../../../../config';

export interface FogLook {
  color: string;
  explored: number;
  unexplored: number;
  blur: number;
  spill: number;
}

/**
 * Fog of war for the three.js boards. Same data as the default sheet, but sampled wide so the grid
 * steps melt away, and carried a little way past the board's edge so the land around a dark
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
      float level(vec2 w) {
        vec2 uv = clamp(w / ${MAP.size.toFixed(1)}, 0.004, 0.996);
        float a = texture2D(uFog, vec2(uv.x, 1.0 - uv.y)).a;
        // 0 visible, about 0.45 explored, about 0.8 unexplored
        return a < 0.451 ? a / 0.451 * ${f.explored.toFixed(3)} : mix(${f.explored.toFixed(3)}, ${f.unexplored.toFixed(3)}, clamp((a - 0.451) / 0.353, 0.0, 1.0));
      }
      void main() {
        float r = ${f.blur.toFixed(2)};
        float o = level(vW) * 0.2;
        for (int i = 0; i < 8; i++) {
          float t = float(i) * 0.7853982;
          o += level(vW + vec2(cos(t), sin(t)) * r * (i % 2 == 0 ? 1.0 : 1.9)) * 0.1;
        }
        vec2 e = max(max(-vW, vW - ${MAP.size.toFixed(1)}), 0.0);
        o = mix(o, ${(f.explored * 0.75).toFixed(3)}, smoothstep(0.0, ${f.spill.toFixed(1)}, length(e)));
        gl_FragColor = vec4(uColor, o);
        #include <colorspace_fragment>
      }`,
  });
}
