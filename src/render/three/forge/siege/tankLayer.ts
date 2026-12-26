import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector2,
  type Material, type WebGLProgramParametersWithUniforms,
} from 'three';
import type { HowitzerAsset } from './asset';
import { CALM, FORGE_UNITS, calm, farTint } from '../units/style';
import { SHADOW_LAYER } from '../../style';
import { DRESS_HOWITZER, DRESS_VERTEX, dressUniforms } from '../skins/dress';
import { QUIET } from '../skins/finishes';
import { specialOf } from '../skins/specials';
import { LOOK } from './look';

/** Everything the vertex shader needs to pose one Howitzer. */
export interface TankPose {
  x: number;
  z: number;
  heave: number;
  hull: number; // world yaw
  turret: number; // yaw relative to the hull
  siege: number; // 0 packed, 1 deployed
  lift: number; // extra gun elevation, radians
  recoil: number;
  drum: number;
  wheelL: number;
  wheelR: number;
  pitch: number;
  roll: number;
  color: readonly number[];
  shade: number;
  burn: number;
  /** The number of its skin, see skins/specials.ts. */
  skin: number;
}

const { howitzer: H, shapesHowitzer: OWN } = FORGE_UNITS.calm;

const VERTEX_HEAD = /* glsl */ `
  attribute vec3 aPart;
  attribute vec4 iPlace;  // x, z, hull yaw, siege
  attribute vec4 iGun;    // turret yaw, extra elevation, recoil, drum
  attribute vec4 iBody;   // left wheels, right wheels, pitch, roll
  attribute vec3 iLook;   // heave, shade, burn
  attribute vec3 iTint;
  uniform sampler2D uPose;
  uniform float uFrames;
  uniform float uCradle;
  uniform float uTurretX;
  varying vec3 vTint;
  varying vec3 vLook;
  varying vec3 vRaw;
  varying vec2 vTurret; // is it the turret's body, and how bright this part is at play zoom
  vec3 qrot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  vec3 yaw(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z); }
  vec3 tip(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(c * v.x - s * v.y, s * v.x + c * v.y, v.z); }
  void track(float part, out vec4 q, out vec3 t) {
    float f = clamp(iPlace.w, 0.0, 1.0) * (uFrames - 1.0);
    int a = int(floor(f));
    int b = min(a + 1, int(uFrames) - 1);
    int row = int(part + 0.5) * 2;
    float k = fract(f);
    q = normalize(mix(texelFetch(uPose, ivec2(a, row), 0), texelFetch(uPose, ivec2(b, row), 0), k));
    t = mix(texelFetch(uPose, ivec2(a, row + 1), 0).xyz, texelFetch(uPose, ivec2(b, row + 1), 0).xyz, k);
  }
  void poseTank(inout vec3 p, inout vec3 n) {
    vRaw = p + aPart.x * 3.7;
    float kind = aPart.y;
    if (kind > 3.5 && kind < 4.5) {
      vec4 qr; vec3 tr;
      track(aPart.x, qr, tr);
      float a = tr.z < 0.0 ? iBody.x : iBody.y;
      p = tip(p, -a);
      n = tip(n, -a);
    } else if (kind > 4.5) {
      float c = cos(iGun.w), s = sin(iGun.w);
      p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z);
      n.yz = vec2(c * n.y - s * n.z, s * n.y + c * n.z);
    }
    vec4 q; vec3 t;
    track(aPart.x, q, t);
    p = qrot(q, p) + t;
    n = qrot(q, n);
    if (kind > 1.5 && kind < 3.5) {
      vec4 cq; vec3 ct;
      track(uCradle, cq, ct);
      p = ct + tip(p - ct, iGun.y);
      n = tip(n, iGun.y);
      if (kind > 2.5) p -= tip(qrot(cq, vec3(1.0, 0.0, 0.0)), iGun.y) * iGun.z;
    }
    bool onTurret = (kind > 0.5 && kind < 3.5) || kind > 4.5;
    bool shell = kind > 0.5 && kind < 1.5;
    vTurret = vec2(shell ? 1.0 : 0.0, shell ? 1.0 : onTurret ? ${H.gun.toFixed(2)} : ${H.hull.toFixed(2)});
    if (onTurret) {
      p.x -= uTurretX;
      p = yaw(p, iGun.x);
      n = yaw(n, iGun.x);
      p.x += uTurretX;
    }
    if (kind < 3.5 || kind > 4.5) {
      // the body rocks around its rear contact, the wheels stay planted
      p.x += 1.4;
      p = tip(p, iBody.z);
      n = tip(n, iBody.z);
      p.x -= 1.4;
      float c = cos(iBody.w), s = sin(iBody.w);
      p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z);
      n.yz = vec2(c * n.y - s * n.z, s * n.y + c * n.z);
    }
    p = yaw(p, iPlace.z);
    n = yaw(n, iPlace.z);
    p += vec3(iPlace.x, iLook.x, iPlace.y);
    vTint = iTint;
    vLook = iLook;
  }`;

const ASH = /* glsl */ `
  // crumbling to ash: holes grow through the part in its own space, so the pattern sticks to the metal
  float ashHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float ashNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(ashHash(i), ashHash(i + vec3(1,0,0)), f.x), mix(ashHash(i + vec3(0,1,0)), ashHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(ashHash(i + vec3(0,0,1)), ashHash(i + vec3(1,0,1)), f.x), mix(ashHash(i + vec3(0,1,1)), ashHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float ash() { return vLook.z > 1.0 ? ashNoise(vRaw * 3.2) * 0.8 + ashNoise(vRaw * 11.0) * 0.2 - (vLook.z - 1.0) * 1.08 : 1.0; }`;

/** Many Howitzers, each in its own pose, in one draw call per detail level (plus one for shadows). */
export class TankLayer {
  readonly meshes: Mesh[] = [];
  /** Casts every Howitzer's shadow from the coarsest model, whichever level is drawn. */
  readonly shadow: Mesh;
  /** Moves every zoom to a coarser level, for slow graphics cards. */
  lodShift = 0;
  private attrs: Array<{ a: InstancedBufferAttribute; size: number }> = [];
  private place: Float32Array;
  private gun: Float32Array;
  private body: Float32Array;
  private look: Float32Array;
  private tint: Float32Array;
  private skin: Float32Array;
  private n = 0;
  readonly material: MeshStandardMaterial;
  private farTint = { value: 0 };
  private calm = { value: 0 };

  /** `ownSteel`: as in the material of the infantry (units/material.ts). */
  constructor(asset: HowitzerAsset, readonly capacity: number, turretX: number, ownSteel = 0) {
    const make = (size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(DynamicDrawUsage);
      this.attrs.push({ a, size });
      return a;
    };
    const [place, gun, body, look, tint, skin] = [make(4), make(4), make(4), make(3), make(3), make(1)];
    this.place = place.array as Float32Array;
    this.gun = gun.array as Float32Array;
    this.body = body.array as Float32Array;
    this.look = look.array as Float32Array;
    this.tint = tint.array as Float32Array;
    this.skin = skin.array as Float32Array;

    const uniforms = {
      uPose: { value: asset.pose },
      uFrames: { value: asset.frames },
      uCradle: { value: asset.cradle },
      uTurretX: { value: turretX },
      uFarTint: this.farTint,
      uQuiet: this.calm,
      uOwnSteel: { value: ownSteel },
      ...dressUniforms(),
    };
    const vertex = (s: WebGLProgramParametersWithUniforms) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}\n${DRESS_VERTEX}`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal; vec3 posed = position; poseTank(posed, objectNormal); vSkin = iSkin; vBind = position;')
        .replace('#include <begin_vertex>', 'vec3 transformed = posed;');
    };
    const mat = (this.material = new MeshStandardMaterial({
      map: asset.color, normalMap: asset.normal, aoMap: asset.orm, roughnessMap: asset.orm, metalnessMap: asset.orm,
      roughness: 1, metalness: 1, normalScale: new Vector2(1, 1), envMapIntensity: 1,
    }));
    const P = LOOK.paint;
    const v3 = (c: readonly number[]) => `vec3(${c.map((x) => x.toFixed(4)).join(', ')})`;
    mat.onBeforeCompile = (s) => {
      vertex(s);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTint;\nvarying vec3 vLook;\nvarying vec3 vRaw;\nvarying vec2 vTurret;\nuniform float uFarTint;\nuniform float uQuiet;\nuniform float uOwnSteel;' + CALM + ASH + DRESS_HOWITZER)
        .replace('#include <map_fragment>', /* glsl */ `
          float left = ash();
          if (left < 0.0) discard;
          vec4 skin = texture2D(map, vMapUv);
          float paint = clamp(skin.a * 2.0 - 1.0, 0.0, 1.0);
          float grey = dot(vTint, vec3(0.3, 0.55, 0.15));
          vec3 tone = max(mix(vec3(grey), vTint, ${P.saturation.toFixed(3)}), 0.0) * ${P.gain.toFixed(3)};
          vec3 orm = texture2D(roughnessMap, vMapUv).rgb;
          Coat coat = Coat(skin.rgb * (1.0 - paint), paint, 1.0, orm.g, orm.b, vec2(0.0), vec2(0.0));
          vec3 team = tone * 1.9;
          float up = facesUp(vNormal);
          vec3 steel = uOwnSteel > 0.0 ? coat.bare * uOwnSteel : plainSteel(coat.bare);
          coat.bare = calmed(coat.bare, steel, team * (1.0 - paint), up * mix(${FORGE_UNITS.calm.coverHowitzer.toFixed(3)}, uOwnSteel > 0.0 ? ${OWN.turret.toFixed(3)} : ${H.turret.toFixed(3)}, vTurret.x), uQuiet);
          vec3 bindX = dFdx(vBind), bindY = dFdy(vBind);
          if (vSkin > 0.5) dress(coat, skin.rgb, team, up, vTurret.x, bindX, bindY);
          diffuseColor.rgb = coat.bare + skin.rgb * team * coat.shade * coat.paint;
          diffuseColor.rgb = mix(diffuseColor.rgb, vTint * mix(${FORGE_UNITS.farTint.metal.toFixed(2)}, 1.0, paint), uFarTint) * vLook.y;
          diffuseColor.rgb *= mix(1.0, vTurret.y, uQuiet * (vSkin > 0.5 ? ${QUIET.howitzer.dimmed.toFixed(3)} : uOwnSteel > 0.0 ? ${OWN.dimmed.toFixed(3)} : 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, ${v3(P.burnt)} + skin.rgb * 0.05, min(vLook.z, 1.0));`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = min(coat.rough + ${FORGE_UNITS.calm.rough.toFixed(3)} * uQuiet, 1.0);`)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = coat.metal;')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (coat.tilt != vec2(0.0)) normal = bumpNormal(normal, -vViewPosition, coat.at, coat.tilt);')
        .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += ${v3(LOOK.ember)} * 0.10 * smoothstep(0.035, 0.0, left);`);
    };
    mat.customProgramCacheKey = () => 'forge-howitzer';
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
    depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = position; vec3 posedNormal = normal; poseTank(transformed, posedNormal);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vLook;\nvarying vec3 vRaw;' + ASH)
        .replace('#include <map_fragment>', 'if (ash() < 0.0) discard;');
    };
    depth.customProgramCacheKey = () => 'forge-howitzer-depth';

    for (const lod of asset.lods) {
      const g = new InstancedBufferGeometry();
      for (const k of ['position', 'normal', 'uv', 'aPart']) g.setAttribute(k, lod.getAttribute(k));
      g.setIndex(lod.index);
      g.setAttribute('iPlace', place);
      g.setAttribute('iGun', gun);
      g.setAttribute('iBody', body);
      g.setAttribute('iLook', look);
      g.setAttribute('iTint', tint);
      g.setAttribute('iSkin', skin);
      g.instanceCount = 0;
      const m = new Mesh(g, mat as Material);
      m.customDepthMaterial = depth;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.visible = false;
      this.meshes.push(m);
    }
    this.shadow = new Mesh(this.meshes[this.meshes.length - 1].geometry, mat as Material);
    this.shadow.customDepthMaterial = depth;
    this.shadow.castShadow = true;
    this.shadow.frustumCulled = false;
    this.shadow.visible = false;
    this.shadow.layers.set(SHADOW_LAYER);
  }

  begin(): void {
    this.n = 0;
  }

  add(t: TankPose): void {
    if (this.n >= this.capacity) return;
    const o = this.n * 4;
    this.place[o] = t.x; this.place[o + 1] = t.z; this.place[o + 2] = t.hull; this.place[o + 3] = t.siege;
    this.gun[o] = t.turret; this.gun[o + 1] = t.lift; this.gun[o + 2] = t.recoil; this.gun[o + 3] = t.drum;
    this.body[o] = t.wheelL; this.body[o + 1] = t.wheelR; this.body[o + 2] = t.pitch; this.body[o + 3] = t.roll;
    const k = this.n * 3;
    this.look[k] = t.heave; this.look[k + 1] = t.shade; this.look[k + 2] = t.burn;
    this.tint.set(t.color as ArrayLike<number>, k);
    this.skin[this.n] = specialOf(t.skin) ? 0 : t.skin; // a special skin has its own model and no finish
    this.n++;
  }

  /** `density` is physical pixels per world unit; it picks the detail level for the whole layer. */
  end(density: number, zoom: number): void {
    this.farTint.value = farTint(zoom);
    this.calm.value = calm(zoom);
    const L = LOOK.lod;
    const level = density >= L.near && this.n <= L.maxNear ? 0 : density >= L.mid ? 1 : 2;
    const drawn = Math.min(this.meshes.length - 1, level + this.lodShift);
    this.shadow.visible = this.n > 0;
    this.meshes.forEach((m, i) => {
      m.visible = i === drawn && this.n > 0;
      (m.geometry as InstancedBufferGeometry).instanceCount = this.n;
    });
    for (const { a, size } of this.attrs) {
      a.clearUpdateRanges();
      if (this.n) {
        a.addUpdateRange(0, this.n * size);
        a.needsUpdate = true;
      }
    }
  }
}
