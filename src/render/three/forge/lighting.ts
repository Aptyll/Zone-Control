import {
  ACESFilmicToneMapping, BackSide, Color, DirectionalLight, Mesh, PCFShadowMap, PMREMGenerator, Scene, ShaderMaterial,
  SphereGeometry, Vector3, type Texture, type WebGLRenderer,
} from 'three';
import type { Camera } from '../../camera';
import { SHADOW_LAYER } from '../style';
import { MAP_STYLE } from './map/style';

export interface LightingLook {
  exposure: number;
  background: string;
  sun: { readonly from: readonly [number, number, number]; color: string; intensity: number };
  shadow: { size: number; reach: number; bias: number; normalBias: number; /** Width of a shadow's soft edge, in world units. */ softness: number };
}

/**
 * Shared light for the whole scene: one sun with a real shadow map fitted to the view, an
 * environment map for reflections and fill, and filmic tone mapping.
 * Models should use MeshStandardMaterial and set castShadow.
 */
export interface ForgeLighting {
  sun: DirectionalLight;
  /** Fit the shadow map to what the camera shows. Call once per frame before rendering. */
  update(cam: Camera): void;
  /** Size of the shadow map in texels. 0 stops drawing shadows, without the pause that rebuilding every shader would cause. */
  setShadows(size: number): void;
}

export function createForgeLighting(gl: WebGLRenderer, scene: Scene, S: LightingLook = MAP_STYLE, environment: { map: Texture; intensity: number } = { map: paintSky(gl), intensity: MAP_STYLE.sky.intensity }): ForgeLighting {
  gl.toneMapping = ACESFilmicToneMapping;
  gl.toneMappingExposure = S.exposure;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = PCFShadowMap;
  gl.setClearColor(new Color(S.background));

  scene.environment = environment.map;
  scene.environmentIntensity = environment.intensity;

  const sun = new DirectionalLight(S.sun.color, S.sun.intensity);
  sun.castShadow = true;
  sun.shadow.mapSize.set(S.shadow.size, S.shadow.size);
  sun.shadow.bias = S.shadow.bias;
  sun.shadow.normalBias = S.shadow.normalBias;
  sun.shadow.camera.layers.enable(SHADOW_LAYER);
  scene.add(sun, sun.target);
  let size: number = S.shadow.size;

  // axes of the shadow map in the world, matching how three orients a light camera (up = +y)
  const dir = new Vector3(...S.sun.from).normalize();
  const right = new Vector3().crossVectors(new Vector3(0, 1, 0), dir).normalize();
  const up = new Vector3().crossVectors(dir, right);
  const p = new Vector3();

  return {
    sun,
    setShadows(texels) {
      if (texels > 0) {
        size = texels;
        sun.shadow.mapSize.set(size, size); // the renderer resizes the map on its next pass
        sun.shadow.autoUpdate = true;
        sun.shadow.camera.layers.mask = 1 | (1 << SHADOW_LAYER);
      } else if (sun.shadow.autoUpdate) {
        // one last pass that sees nothing leaves an empty map behind
        size = 16;
        sun.shadow.mapSize.set(size, size);
        sun.shadow.camera.layers.mask = 1 << 31;
        sun.shadow.autoUpdate = false;
        sun.shadow.needsUpdate = true;
      }
    },
    update(cam) {
      const b = cam.bounds(3);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const x of [b.x0, b.x1]) {
        for (const z of [b.y0, b.y1]) {
          for (const h of [-8, 10]) {
            p.set(x, h, z);
            const u = p.dot(right), v = p.dot(up);
            x0 = Math.min(x0, u); x1 = Math.max(x1, u);
            y0 = Math.min(y0, v); y1 = Math.max(y1, v);
          }
        }
      }
      // sizes move in steps and the center moves in whole texels, so shadow edges do not crawl while panning
      const step = 1.12;
      const half = Math.pow(step, Math.ceil(Math.log(Math.max(x1 - x0, y1 - y0) / 2) / Math.log(step)));
      const texel = (2 * half) / size;
      // the blur is counted in texels; tie it to the world so shadows look the same at every zoom
      sun.shadow.radius = Math.min(5, Math.max(1, S.shadow.softness / texel));
      const u = Math.round((x0 + x1) / 2 / texel) * texel;
      const v = Math.round((y0 + y1) / 2 / texel) * texel;
      sun.target.position.set(0, 0, 0).addScaledVector(right, u).addScaledVector(up, v);
      const reach = half * 1.5 + S.shadow.reach;
      sun.position.copy(sun.target.position).addScaledVector(dir, reach);
      const c = sun.shadow.camera;
      c.left = c.bottom = -half;
      c.right = c.top = half;
      c.near = 1;
      c.far = reach * 2;
      c.updateProjectionMatrix();
      sun.target.updateMatrixWorld();
    },
  };
}

/** A tiny procedural sky: overcast blue above, pale horizon, warm glow around the sun, dark ground. */
function paintSky(gl: WebGLRenderer) {
  const S = MAP_STYLE;
  const s = new Scene();
  const mat = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: {
      uZ: { value: new Color(S.sky.zenith) },
      uH: { value: new Color(S.sky.horizon) },
      uG: { value: new Color(S.sky.ground) },
      uS: { value: new Color(S.sky.glow) },
      uD: { value: new Vector3(...S.sun.from).normalize() },
    },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uZ; uniform vec3 uH; uniform vec3 uG; uniform vec3 uS; uniform vec3 uD;
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec3 c = mix(uH, uZ, pow(clamp(d.y, 0.0, 1.0), 0.6));
        // broken cloud bands give metal and water something to reflect
        float cl = sin(d.x * 5.0 + 1.3) * sin(d.z * 4.0 + d.x * 3.0) * 0.5 + 0.5;
        c *= 0.75 + 0.6 * smoothstep(0.35, 0.8, cl);
        c = mix(c, uG, smoothstep(0.06, -0.06, d.y));
        float g = max(dot(d, uD), 0.0);
        c += uS * (pow(g, 6.0) * 0.8 + pow(g, 60.0) * 5.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  s.add(new Mesh(new SphereGeometry(10, 48, 24), mat));
  const pm = new PMREMGenerator(gl);
  const t = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return t;
}
