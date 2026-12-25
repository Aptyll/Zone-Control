import { Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { ARENA } from './arena/style';

/** What is behind the board when it is seen from low down: a dark room with a little haze along the horizon, which the floor sinks into. */
export function backdrop(): Mesh {
  const mat = new ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { uHaze: { value: new Color(ARENA.haze) }, uDark: { value: new Color(ARENA.background) } },
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        gl_Position = vec4(position.xy * 2.0, 1.0, 1.0);
        vec4 far = inverse(projectionMatrix) * vec4(gl_Position.xy, 1.0, 1.0);
        vRay = transpose(mat3(viewMatrix)) * far.xyz;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uHaze;
      uniform vec3 uDark;
      varying vec3 vRay;
      void main() {
        gl_FragColor = vec4(mix(uHaze, uDark, smoothstep(-0.01, 0.13, normalize(vRay).y)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(1, 1), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}
