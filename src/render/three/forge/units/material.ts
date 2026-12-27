import { MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector2, Vector3, Vector4, type IUniform } from 'three';
import { DRESS_SOLDIER, DRESS_VERTEX, dressUniforms } from '../skins/dress';
import type { UnitAsset } from './assets';
import { CALM, FORGE_UNITS as F } from './style';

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
  /** See `calm` in the style file. */
  calm: IUniform<number>;
  /** How far bare metal has turned to the team color. */
  tint: IUniform<number>;
}

/** How far a pane that shows the horizon turns a ray, in radians: twice as far as it hangs over. */
const HANG = (F.glass.hang * Math.PI) / 90;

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

/** `ownSteel` is for a model whose metal keeps its color at play zoom: how much of its light stays. 0 for the standard ones. */
export function unitMaterial(type: number, asset: UnitAsset, lod: number, ownSteel = 0): UnitMaterial {
  const maps = asset.maps[lod];
  const teamGain = { value: F.teamGain };
  const far = { value: 0 };
  const tint = { value: 0 };
  const calm = { value: 0 };
  const look = F.farLook[type];
  const uniforms = {
    uFarLook: { value: new Vector4(look.paint, look.metal, look.gun, look.thick) },
    uGunAxis: { value: gunAxis(asset, lod) },
    uFar: far,
    uFarLift: { value: new Vector3(F.far.paint, F.far.metal, F.far.edgeShade) },
    uFarTint: tint,
    uQuiet: calm,
    uOwnSteel: { value: ownSteel },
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
        uniform float uQuiet;
        uniform float uOwnSteel;
        ${CALM}
        ${DRESS_SOLDIER}
        /** What glass that looks this way shows of the hall: a dark floor, a sharp horizon and a dark ceiling. */
        vec3 mirrored(vec3 way) {
          vec3 seen = reflect(isOrthographic ? vec3(0.0, 0.0, -1.0) : -normalize(vViewPosition), way);
          vec3 sky = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          float up = dot(seen, sky) + dot(vec2(length(sky.xy), sky.z), vec2(${Math.sin(HANG).toFixed(4)}, ${Math.cos(HANG).toFixed(4)}));
          return vec3(${F.glass.light.join(', ')}) * (${F.glass.dim.toFixed(3)} + smoothstep(-${F.glass.soft.toFixed(3)}, 0.0, up) * exp(-${F.glass.fade.toFixed(1)} * max(up, 0.0)));
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 uM = texture2D(uMask, vMapUv).rgb;
        vec3 uN = texture2D(uPacked, vMapUv).rgb;
        vec3 paint = texture2D(map, vMapUv).rgb;
        // saturation is tuned against the filmic tone mapping, which greys bright paint
        vec3 tint = mix(vec3(dot(vTeam.rgb, vec3(0.3, 0.55, 0.15))), vTeam.rgb, uSaturation);
        tint = max(tint, vec3(0.0));
        Coat coat = Coat(paint * (1.0 - uM.r), uM.r, 1.0, uM.g, uM.b, vec2(0.0), vec2(0.0));
        // before a finish goes on: from far away it blends back to this coat
        vec3 team = tint * uTeamGain;
        float up = facesUp(vNormal) * (1.0 - vGun);
        vec3 steel = uOwnSteel > 0.0 ? coat.bare * uOwnSteel : plainSteel(coat.bare);
        coat.bare = calmed(coat.bare, steel, team * (1.0 - uM.r), up * ${F.calm.cover.toFixed(3)}, uQuiet);
        vec3 bindX = dFdx(vBind), bindY = dFdy(vBind);
        if (vSkin > 0.5) dress(coat, paint, team, up, 0.0, bindX, bindY);
        float glass = 1.0 - smoothstep(${F.glass.under.map((n) => n.toFixed(3)).join(', ')}, uM.g);
        coat.bare = mix(coat.bare, vec3(${F.glass.color.join(', ')}), glass);
        coat.paint *= 1.0 - glass;
        coat.rough = mix(coat.rough, ${F.glass.rough.toFixed(3)}, glass);
        coat.metal *= 1.0 - glass;
        diffuseColor.rgb = coat.bare + paint * team * coat.shade * coat.paint;
        // zoomed out, metal takes the team color too, in a pattern of light and dark that differs per unit type
        vec3 small = mix(tint * mix(uFarLook.y, uFarLook.x, uM.r), vec3(0.85, 0.88, 0.92) * uFarLook.z, vGun);
        diffuseColor.rgb = mix(diffuseColor.rgb, small, uFarTint) * vTeam.a;
        // a flash below zero is a fallen body, which turns to the color of the floor
        float dead = max(-vFlash, 0.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${F.corpse.stone.join(', ')}), dead);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = clamp(coat.rough + ${F.calm.rough.toFixed(3)} * uQuiet, 0.16, 1.0);\nroughnessFactor = mix(roughnessFactor, 0.95, dead);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = coat.metal * (1.0 - dead);')
      .replace('#include <normal_fragment_maps>', `normal = bumpNormal(normal, -vViewPosition, vMapUv, (uN.xy * 2.0 - 1.0) * mix(1.0, ${F.calm.relief.toFixed(3)}, uQuiet));\nif (coat.tilt != vec2(0.0)) normal = bumpNormal(normal, -vViewPosition, coat.at, coat.tilt);`)
      .replace('#include <emissivemap_fragment>', `if (glass > 0.01) totalEmissiveRadiance += mirrored(nonPerturbedNormal) * mix(vec3(1.0), team, ${F.glass.tint.toFixed(3)}) * glass * (1.0 - uQuiet) * (1.0 - dead) * vTeam.a;
        totalEmissiveRadiance += (diffuseColor.rgb * ${F.hit.paint.toFixed(3)} + ${F.hit.white.toFixed(3)}) * max(vFlash, 0.0) + diffuseColor.rgb * mix(uFarLift.y, uFarLift.x, uM.r) * uFar;`)
      .replace('#include <aomap_fragment>', /* glsl */ `
        float crease = mix(uN.b, 1.0, dead);
        reflectedLight.indirectDiffuse *= crease;
        reflectedLight.indirectSpecular *= crease * crease;
        reflectedLight.directDiffuse *= mix(0.45, 1.0, crease);
        // darken surfaces that turn away from the camera, so bodies separate inside a crowd
        float facing = smoothstep(0.0, 0.5, abs(dot(normalize(vNormal), normalize(vViewPosition))));
        float rim = mix(mix(uEdgeShade, uFarLift.z, uFar), 1.0, max(facing, dead));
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
  return { body, depth, teamGain, far, tint, calm };
}
