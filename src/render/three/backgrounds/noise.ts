import { Camera, LinearFilter, LinearMipmapLinearFilter, Mesh, PlaneGeometry, RepeatWrapping, ShaderMaterial, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';

const SIZE = 512;

/**
 * Clouds, heaps and ridges as one picture that can be laid side by side without a seam. The graphics card draws it
 * once, so a sky costs a few looks at this picture per pixel in place of hundreds of steps of math. `anisotropy` keeps it
 * sharp on surfaces that are seen at a flat angle.
 */
export function noisePicture(gl: WebGLRenderer, anisotropy = 8): Texture {
  const target = new WebGLRenderTarget(SIZE, SIZE, {
    wrapS: RepeatWrapping, wrapT: RepeatWrapping, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      vec2 random(vec2 p, float seed) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))) + seed) * 43758.5453); }
      /** Smooth hills and valleys around 0. The grid repeats after so many steps. */
      float hills(vec2 p, float steps, float seed) {
        p *= steps;
        vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        float h[4];
        for (int k = 0; k < 4; k++) {
          vec2 o = vec2(float(k & 1), float(k >> 1));
          float turn = random(mod(i + o, steps), seed).x * 6.2831853;
          h[k] = dot(vec2(cos(turn), sin(turn)), f - o);
        }
        return mix(mix(h[0], h[1], u.x), mix(h[2], h[3], u.x), u.y);
      }
      /** How far it is to the nearest of many scattered points. */
      float heap(vec2 p, float steps, float seed) {
        p *= steps;
        vec2 i = floor(p), f = p - i;
        float d = 1.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 o = vec2(float(x), float(y)), r = o + random(mod(i + o, steps), seed) - f;
          d = min(d, dot(r, r));
        }
        return sqrt(d);
      }
      float clouds(float seed) {
        float sum = 0.0, k = 0.5, steps = 4.0;
        for (int i = 0; i < 7; i++) {
          sum += k * hills(vAt, steps, seed + steps);
          k *= 0.5;
          steps *= 2.0;
        }
        return 0.5 + 0.8 * sum;
      }
      float ridges(float seed) {
        float sum = 0.0, k = 0.5, steps = 4.0;
        for (int i = 0; i < 6; i++) {
          float r = 1.0 - min(1.0, abs(hills(vAt, steps, seed + steps)) * 2.2);
          sum += k * r * r;
          k *= 0.5;
          steps *= 2.0;
        }
        return sum;
      }
      void main() {
        float heaps = 1.0 - 0.6 * heap(vAt, 5.0, 3.0) - 0.27 * heap(vAt, 11.0, 5.0) - 0.13 * heap(vAt, 23.0, 7.0);
        gl_FragColor = vec4(clouds(11.0), clouds(47.0), heaps, ridges(83.0));
      }`,
  }));
  gl.setRenderTarget(target);
  gl.render(quad, new Camera());
  gl.setRenderTarget(null);
  quad.geometry.dispose();
  quad.material.dispose();
  return target.texture;
}
