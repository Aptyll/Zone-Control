import {
  BackSide, Color, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, PCFShadowMap, PMREMGenerator, PlaneGeometry, Scene, ShadowMaterial,
  SphereGeometry, type WebGLRenderer,
} from 'three';
import { MAP } from '../../../config';

/** Stand-in light rig for ?art=forge: one shadow-casting key, a cool rim, dusk fill, and a small reflection map. */
export const FORGE_LIGHT = {
  key: { from: [-0.55, 1, 0.45] as [number, number, number], color: '#ffe9cc', intensity: 3.0 },
  rim: { from: [0.6, 0.55, -0.8] as [number, number, number], color: '#8fb4ff', intensity: 1.1 },
  sky: '#9fb2d8',
  ground: '#3a322c',
  ambient: 0.55,
  env: 0.75,
  shadow: { size: 2048, opacity: 0.55, radius: 3 },
};

function environment(gl: WebGLRenderer): Scene['environment'] {
  const s = new Scene();
  const box = (w: number, h: number, c: string, k: number, x: number, y: number, z: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k) }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  s.add(new Mesh(new SphereGeometry(50, 16, 8), new MeshBasicMaterial({ color: '#2a3140', side: BackSide })));
  box(100, 100, '#17140f', 1, 0, -20, 0);
  box(16, 9, '#fff0d8', 7, -14, 20, 12);
  box(24, 6, '#a9c4ff', 3, 16, 12, -20);
  box(8, 14, '#ffd9b0', 1.6, -24, 6, -6);
  const pm = new PMREMGenerator(gl);
  const rt = pm.fromScene(s, 0.03);
  pm.dispose();
  return rt.texture;
}

export interface ForgeLighting {
  /** Fits the shadow map to what the camera sees. */
  update(x: number, z: number, halfW: number, halfDepth: number): void;
}

export function createForgeLighting(gl: WebGLRenderer, scene: Scene): ForgeLighting {
  const L = FORGE_LIGHT;
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = PCFShadowMap;
  const key = new DirectionalLight(L.key.color, L.key.intensity);
  key.castShadow = true;
  key.shadow.mapSize.set(L.shadow.size, L.shadow.size);
  key.shadow.radius = L.shadow.radius;
  const rim = new DirectionalLight(L.rim.color, L.rim.intensity);
  rim.position.set(...L.rim.from);
  scene.add(key, key.target, rim, new HemisphereLight(L.sky, L.ground, L.ambient));
  scene.environment = environment(gl);
  scene.environmentIntensity = L.env;
  const catcher = new Mesh(new PlaneGeometry(MAP.size, MAP.size), new ShadowMaterial({ opacity: L.shadow.opacity }));
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.set(MAP.size / 2, 0.012, MAP.size / 2);
  catcher.receiveShadow = true;
  scene.add(catcher);
  return {
    update(x, z, halfW, halfDepth) {
      const r = Math.min(MAP.size * 0.75, Math.hypot(halfW, halfDepth) + 3);
      const c = key.shadow.camera;
      // snap to whole texels so shadow edges do not crawl while the camera pans
      const texel = (2 * r) / L.shadow.size;
      const sx = Math.round(x / texel) * texel;
      const sz = Math.round(z / texel) * texel;
      key.target.position.set(sx, 0, sz);
      key.position.set(sx + L.key.from[0] * 120, L.key.from[1] * 120, sz + L.key.from[2] * 120);
      c.left = c.bottom = -r;
      c.right = c.top = r;
      c.near = 10;
      c.far = 120 * 1.3 + r * 2;
      key.shadow.normalBias = texel * 1.2;
      c.updateProjectionMatrix();
    },
  };
}
