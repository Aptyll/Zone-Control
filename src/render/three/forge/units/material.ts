import { MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector2, Vector3, Vector4, type IUniform } from 'three';
import { DRESS_FRAGMENT, DRESS_VERTEX, dressUniforms } from '../skins/dress';
import type { UnitAsset } from './assets';
import { FORGE_UNITS as F } from './style';

/**
 * Skins every vertex to one bone whose matrices come from a texture, and cross-fades three poses, with
 * separate weights above and below the waist so a unit can aim while its legs run.
 * iPose = (idle frame, run frame, fire frame, hit flash). Frames are fractional and interpolated.
 * iBlend = (run, fire) weights of the legs, then of the upper body. Idle gets what is left.
 * iMotion = (upper body yaw, lean forward, lean right, squash). Leans grow with height, so feet stay planted.
 */
const SKIN = /* glsl */ `
  attribute float _bone;
  attribute vec4 iPose;
  attribute vec4 iBlend;
  attribute vec4 iMotion;
  uniform sampler2D uBones;
  uniform float uFarTint;
  uniform vec4 uFarLook; // paint, metal, weapon, weapon thickness
  uniform vec2 uGunAxis;
  bool gunBone() { return abs(_bone - 15.0) < 0.5; }
  /** Zoomed out, the weapon is drawn thicker around its own barrel line. */
  vec3 bindPoint(vec3 p) {
    if (gunBone()) p.yz = uGunAxis + (p.yz - uGunAxis) * mix(1.0, uFarLook.w, uFarTint);
    return p;
  }
  mat4 boneFrame(int f) {
    int b = int(_bone + 0.5) * 3;
    vec4 r0 = texelFetch(uBones, ivec2(b, f), 0);
    vec4 r1 = texelFetch(uBones, ivec2(b + 1, f), 0);
    vec4 r2 = texelFetch(uBones, ivec2(b + 2, f), 0);
    return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
  }
  mat4 bonePose(float frame) {
    int f = int(frame);
    float k = frame - float(f);
    mat4 m = boneFrame(f);
    return k > 0.01 ? m * (1.0 - k) + boneFrame(f + 1) * k : m;
  }
  bool upperBone() { return (_bone > 0.5 && _bone < 8.5) || _bone > 14.5; }
  mat4 unitSkin() {
    vec2 w = upperBone() ? iBlend.zw : iBlend.xy;
    float idle = 1.0 - w.x - w.y;
    mat4 m = mat4(0.0);
    if (idle > 0.004) m += bonePose(iPose.x) * idle;
    if (w.x > 0.004) m += bonePose(iPose.y) * w.x;
    if (w.y > 0.004) m += bonePose(iPose.z) * w.y;
    if (upperBone() && iMotion.x != 0.0) {
      float c = cos(iMotion.x), s = sin(iMotion.x);
      m = mat4(c, 0.0, s, 0.0, 0.0, 1.0, 0.0, 0.0, -s, 0.0, c, 0.0, 0.0, 0.0, 0.0, 1.0) * m;
    }
    return m;
  }
  vec3 unitLean(vec3 p) {
    p.y *= 1.0 - iMotion.w;
    p.xz += iMotion.yz * p.y;
    return p;
  }
`;

export interface UnitMaterial {
  body: MeshStandardMaterial;
  depth: MeshDepthMaterial;
  teamGain: IUniform<number>;
  /** 0 at close zoom, 1 fully zoomed out. */
  far: IUniform<number>;
  /** How far bare metal has turned to the team color. */
  tint: IUniform<number>;
}

/** Height and side offset of the barrel in the bind pose: the middle of the weapon's front third. */
function gunAxis(asset: UnitAsset, lod: number): Vector2 {
  const g = asset.lods[lod];
  const at = g.getAttribute('position');
  const bone = g.getAttribute('_bone');
  const gun: number[] = [];
  for (let i = 0; i < at.count; i++) if (Math.round(bone.getX(i)) === 15) gun.push(i);
  gun.sort((a, b) => at.getX(b) - at.getX(a));
  gun.length = Math.ceil(gun.length / 3);
  const n = Math.max(1, gun.length);
  return new Vector2(gun.reduce((s, i) => s + at.getY(i), 0) / n, gun.reduce((s, i) => s + at.getZ(i), 0) / n);
}

export function unitMaterial(type: number, asset: UnitAsset, lod: number): UnitMaterial {
  const maps = asset.maps[lod];
  const teamGain = { value: F.teamGain };
  const far = { value: 0 };
  const tint = { value: 0 };
  const look = F.farLook[type];
  const uniforms = {
    uFarLook: { value: new Vector4(look.paint, look.metal, look.gun, look.thick) },
    uGunAxis: { value: gunAxis(asset, lod) },
    uFar: far,
    uFarLift: { value: new Vector3(F.far.paint, F.far.metal, F.far.edgeShade) },
    uFarTint: tint,
    uBones: { value: asset.bones },
    uMask: { value: maps.mask },
    uPacked: { value: maps.normal },
    uTeamGain: teamGain,
    uSaturation: { value: F.saturation },
    uEdgeShade: { value: F.edgeShade },
    ...dressUniforms(),
  };
  const body = new MeshStandardMaterial({ map: maps.albedo, roughness: 1, metalness: 1, envMapIntensity: F.envIntensity });
  body.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN}\n${DRESS_VERTEX}\nattribute vec4 iTeam;\nvarying float vGun;\nvarying vec4 vTeam;\nvarying float vFlash;`)
      .replace('#include <beginnormal_vertex>', 'mat4 uSkin = unitSkin();\nvec3 objectNormal = normalize(mat3(uSkin) * normal);\nvGun = gunBone() ? 1.0 : 0.0;\nvTeam = iTeam;\nvFlash = iPose.w;\nvSkin = iSkin;\nvBind = position;')
      .replace('#include <begin_vertex>', 'vec3 transformed = unitLean((uSkin * vec4(bindPoint(position), 1.0)).xyz);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform sampler2D uMask;
        uniform sampler2D uPacked;
        uniform float uTeamGain;
        uniform float uSaturation;
        uniform float uEdgeShade;
        uniform float uFar;
        uniform float uFarTint;
        uniform vec4 uFarLook;
        varying float vGun;
        uniform vec3 uFarLift; // paint, metal, edge shade
        varying vec4 vTeam;
        varying float vFlash;
        ${DRESS_FRAGMENT}
        // tangent frame from screen derivatives, so the models need no tangents
        vec3 bumpNormal(vec3 n, vec3 p, vec2 uv, vec2 t) {
          vec3 dp1 = dFdx(p), dp2 = dFdy(p);
          vec2 du1 = dFdx(uv), du2 = dFdy(uv);
          vec3 q1 = cross(dp2, n), q0 = cross(n, dp1);
          vec3 T = q1 * du1.x + q0 * du2.x;
          vec3 B = q1 * du1.y + q0 * du2.y;
          float d = max(dot(T, T), dot(B, B));
          if (d == 0.0) return n;
          float s = inversesqrt(d);
          return normalize(T * s * t.x - B * s * t.y + n * sqrt(max(0.0, 1.0 - dot(t, t))));
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 uM = texture2D(uMask, vMapUv).rgb;
        vec3 uN = texture2D(uPacked, vMapUv).rgb;
        vec3 paint = texture2D(map, vMapUv).rgb;
        // saturation is tuned against the filmic tone mapping, which greys bright paint
        vec3 tint = mix(vec3(dot(vTeam.rgb, vec3(0.3, 0.55, 0.15))), vTeam.rgb, uSaturation);
        tint = max(tint, vec3(0.0));
        Coat coat = Coat(paint * (1.0 - uM.r), uM.r, 1.0, uM.g, uM.b, vec2(0.0), vec2(0.0));
        vec3 bindX = dFdx(vBind), bindY = dFdy(vBind);
        if (vSkin > 0.5) dress(coat, paint, bindX, bindY);
        diffuseColor.rgb = coat.bare + paint * tint * uTeamGain * coat.shade * coat.paint;
        // zoomed out, metal takes the team color too, in a pattern of light and dark that differs per unit type
        vec3 small = mix(tint * mix(uFarLook.y, uFarLook.x, uM.r), vec3(0.85, 0.88, 0.92) * uFarLook.z, vGun);
        diffuseColor.rgb = mix(diffuseColor.rgb, small, uFarTint) * vTeam.a;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(coat.rough, 0.16, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = coat.metal;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpNormal(normal, -vViewPosition, vMapUv, uN.xy * 2.0 - 1.0);\nif (coat.tilt != vec2(0.0)) normal = bumpNormal(normal, -vViewPosition, coat.at, coat.tilt);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += (vTeam.rgb * 0.6 + 0.4) * vFlash + diffuseColor.rgb * mix(uFarLift.y, uFarLift.x, uM.r) * uFar;')
      .replace('#include <aomap_fragment>', /* glsl */ `
        reflectedLight.indirectDiffuse *= uN.b;
        reflectedLight.indirectSpecular *= uN.b * uN.b;
        reflectedLight.directDiffuse *= mix(0.45, 1.0, uN.b);
        // darken surfaces that turn away from the camera, so bodies separate inside a crowd
        float facing = smoothstep(0.0, 0.5, abs(dot(normalize(vNormal), normalize(vViewPosition))));
        float rim = mix(mix(uEdgeShade, uFarLift.z, uFar), 1.0, facing);
        reflectedLight.directDiffuse *= rim;
        reflectedLight.indirectDiffuse *= rim;`);
  };
  body.customProgramCacheKey = () => 'forge-unit';
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  depth.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SKIN}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = unitLean((unitSkin() * vec4(bindPoint(position), 1.0)).xyz);');
  };
  depth.customProgramCacheKey = () => 'forge-unit-depth';
  return { body, depth, teamGain, far, tint };
}
