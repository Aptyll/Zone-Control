// Zone Control concept scene: "neon vector" renderer (raw WebGL2, no libraries).
// Pipeline: procedural ground (grid, rings, territory, scorch) -> one instanced
// draw of signed-distance shapes into a half-float HDR target -> dual-filter
// bloom chain -> tonemap, vignette and grain composite.
'use strict';

(function () {
  // ----------------------------------------------------------------- palette
  // Team colors are the colorblind-safe set from docs/design/visual-style.md.
  const HEX = {
    team: ['#4DB3FF', '#FF9F1C', '#E67FC0', '#F2E24C'],
    ringBase: ['#070B12', '#07100F', '#0B0A17', '#120A14'],
    ringLine: ['#3A6EA8', '#2FD3C4', '#9A7BFF', '#FFB347'],
    crystal: ['#58C7FF', '#FF5A6E', '#B57BFF'],
    danger: '#FF3B3B',
    mineral: '#FFD54A',
    slow: '#9BE8FF',
    nukeCore: '#FFF3C4',
    nukeFire: '#FF7A2E',
    void: '#030407',
  };
  function lin(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.pow(c / 255, 2.2));
  }
  const COL = {
    team: HEX.team.map(lin), ringBase: HEX.ringBase.map(lin), ringLine: HEX.ringLine.map(lin),
    crystal: HEX.crystal.map(lin), danger: lin(HEX.danger), mineral: lin(HEX.mineral), slow: lin(HEX.slow),
    nukeCore: lin(HEX.nukeCore), nukeFire: lin(HEX.nukeFire), void: lin(HEX.void),
  };

  // Shape ids shared with the fragment shader.
  const S = { SOFT: 0, UNIT: 1, RING: 6, STREAK: 7, BUNKER: 8, CRYSTAL: 9, TOWER: 10, NUKE: 11, BOX: 12, DISC: 14, FLARE: 15 };

  const SDF = `
  float sdCircle(vec2 p, float r){ return length(p) - r; }
  float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
  float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
  float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2){
    vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
    vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
    vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
    vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
    vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
    float s = sign(e0.x * e2.y - e0.y * e2.x);
    vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                     vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
                     vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
    return -sqrt(d.x) * sign(d.y);
  }
  float sdHex(vec2 p, float r){
    const vec3 k = vec3(-0.866025404, 0.5, 0.577350269);
    p = abs(p.yx);
    p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }
  float sdOct(vec2 p, float r){
    const vec3 k = vec3(-0.9238795325, 0.3826834323, 0.4142135623);
    p = abs(p);
    p -= 2.0 * min(dot(vec2(k.x, k.y), p), 0.0) * vec2(k.x, k.y);
    p -= 2.0 * min(dot(vec2(-k.x, k.y), p), 0.0) * vec2(-k.x, k.y);
    p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
    return length(p) * sign(p.y);
  }
  float ndot(vec2 a, vec2 b){ return a.x * b.x - a.y * b.y; }
  float sdRhombus(vec2 p, vec2 b){
    p = abs(p);
    float h = clamp(ndot(b - 2.0 * p, b) / dot(b, b), -1.0, 1.0);
    float d = length(p - 0.5 * b * vec2(1.0 - h, 1.0 + h));
    return d * sign(p.x * b.y + p.y * b.x - b.x * b.y);
  }
  mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

  // Unit silhouettes. +x is forward. markD < 0 marks the dark detail.
  float unitSDF(int t, vec2 p, float tur, out float markD){
    markD = 1e5;
    if (t == 0) { // Trooper: small disc with a stub barrel
      float d = min(sdCircle(p, 0.42), sdSeg(p, vec2(0.1, 0.0), vec2(0.74, 0.0)) - 0.09);
      markD = sdCircle(p, 0.13);
      return d;
    }
    if (t == 1) { // Striker: notched arrowhead
      float a = sdTri(p, vec2(0.66, 0.0), vec2(-0.5, 0.48), vec2(-0.5, -0.48));
      float n = sdTri(p, vec2(-0.12, 0.0), vec2(-0.7, 0.34), vec2(-0.7, -0.34));
      return max(a, -n);
    }
    if (t == 2) { // Warden: heavy chamfered block with a square inset
      float d = max(sdBox(p, vec2(0.66)), (abs(p.x) + abs(p.y) - 0.98) * 0.7071);
      markD = abs(sdBox(p, vec2(0.27))) - 0.055;
      return d;
    }
    if (t == 3) { // Marksman: tall diamond with a long thin barrel
      float d = min(sdRhombus(p, vec2(0.66, 0.38)), sdSeg(p, vec2(0.3, 0.0), vec2(1.45, 0.0)) - 0.055);
      markD = sdBox(p + vec2(0.08, 0.0), vec2(0.3, 0.035));
      return d;
    }
    // Howitzer: hexagon hull with a turret that turns to its target
    float hull = sdHex(p, 0.95);
    vec2 q = rot2(-tur) * p;
    float tu = min(sdCircle(q, 0.46), sdSeg(q, vec2(0.2, 0.0), vec2(1.75, 0.0)) - 0.14);
    markD = abs(tu) - 0.06;
    return min(hull, tu);
  }
  `;

  const VS = `#version 300 es
  layout(location=0) in vec2 aCorner;
  layout(location=1) in vec4 a0;
  layout(location=2) in vec4 a1;
  layout(location=3) in vec4 a2;
  layout(location=4) in vec4 a3;
  uniform vec2 uCam; uniform float uPpu; uniform vec2 uView;
  out vec2 vLocal;
  flat out float vShape; flat out float vGlow; flat out vec4 vColor; flat out vec4 vParams; flat out vec2 vSize;
  mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
  void main(){
    vec2 local = aCorner * a0.zw;
    vec2 w = a0.xy + rot2(a1.x) * local;
    vec2 s = (w - uCam) * uPpu;
    gl_Position = vec4(s.x / (uView.x * 0.5), -s.y / (uView.y * 0.5), 0.0, 1.0);
    vLocal = local; vShape = a1.y; vGlow = a1.z; vColor = a2; vParams = a3; vSize = a0.zw;
  }`;

  const FS = `#version 300 es
  precision highp float;
  in vec2 vLocal;
  flat in float vShape; flat in float vGlow; flat in vec4 vColor; flat in vec4 vParams; flat in vec2 vSize;
  uniform float uPx; uniform float uTime; uniform float uFill;
  out vec4 o;
  ${SDF}
  float cover(float d){ return 1.0 - smoothstep(-uPx, uPx, d); }
  float line(float d, float w){ return 1.0 - smoothstep(w - uPx, w + uPx, abs(d)); }
  void shade();
  void main(){
    shade();
    // fade every additive halo to zero before the quad edge, so no square cut-offs
    if (int(vShape + 0.5) != 12) {
      vec2 e = abs(vLocal) / vSize;
      o *= 1.0 - smoothstep(0.82, 1.0, max(e.x, e.y));
    }
  }
  void shade(){
    vec2 p = vLocal;
    int sh = int(vShape + 0.5);
    vec3 col = vColor.rgb;
    if (sh == 0) { // soft additive glow
      float r = length(p) / vSize.x;
      float g = exp(-r * r * 5.0) * (1.0 - smoothstep(0.75, 1.0, r));
      o = vec4(col * g * vColor.a, 0.0); return;
    }
    if (sh >= 1 && sh <= 5) { // units
      float md; float d = unitSDF(sh - 1, p, vParams.y, md);
      float c = cover(d);
      float rimW = max(0.085, 1.4 * uPx);
      float rim = c * (1.0 - smoothstep(rimW - uPx, rimW + uPx, -d));
      float inner = smoothstep(-0.5, 0.0, d);
      vec3 rgb = col * (uFill * (0.5 + 0.6 * inner)) * c + col * 1.9 * rim + vec3(0.12) * rim;
      float mk = cover(md) * c;
      rgb = mix(rgb, col * 0.05, mk * 0.88);
      rgb = mix(rgb, mix(col, vec3(1.0), 0.6) * 1.5 * c, vParams.z * 0.6); // hit flash
      rgb = mix(rgb, mix(rgb, vec3(0.6, 1.4, 2.0) * c, 0.45), vParams.w); // slowed: icy tint
      float gl = exp(-max(d, 0.0) / 0.32) * vGlow * (1.0 - c);
      rgb += col * gl * 0.35;
      o = vec4(rgb, c * 0.96); return;
    }
    if (sh == 6) { // ring: radius p.y, thickness p.z, dashes p.w
      float r = length(p);
      float d = abs(r - vParams.y) - vParams.z * 0.5;
      float c = cover(d);
      if (vParams.w > 0.5) {
        float a = atan(p.y, p.x) / 6.2831853 * vParams.w;
        c *= step(0.45, fract(a));
      }
      float g = exp(-max(d, 0.0) / max(vParams.z * 2.0, 0.15)) * vGlow;
      o = vec4(col * (c + g) * vColor.a, c * vColor.a * 0.0); return;
    }
    if (sh == 7) { // streak: half length p.y, head radius p.z, tail falloff power p.w
      float L = vParams.y;
      float k = clamp((p.x + L) / (2.0 * L), 0.0, 1.0);
      float r = vParams.z * mix(0.25, 1.0, k);
      float d = length(vec2(max(abs(p.x) - L, 0.0), p.y)) - r;
      float c = cover(d);
      float bright = pow(k, max(vParams.w, 0.01));
      float core = c * (1.0 - smoothstep(0.0, r * 0.9 + uPx, abs(p.y)));
      vec3 rgb = (col * c + vec3(1.0) * core * 0.6 * length(col)) * bright;
      rgb += col * exp(-max(d, 0.0) / 0.25) * vGlow * bright * (1.0 - c);
      o = vec4(rgb * vColor.a, 0.0); return;
    }
    if (sh == 8) { // bunker: octagon, inner frame, unit icon of what it spawns
      float d = sdOct(p, 2.75);
      float c = cover(d);
      float rim = c * (1.0 - smoothstep(0.16 - uPx, 0.16 + uPx, -d));
      float frame = line(sdOct(p, 2.05), max(0.05, 0.8 * uPx)) * c;
      float md; float id = unitSDF(int(vParams.y + 0.5), rot2(1.5708) * p / 1.55, 0.0, md) * 1.55;
      float ic = cover(id);
      float icRim = ic * (1.0 - smoothstep(0.1 - uPx, 0.1 + uPx, -id));
      float hpArc = 0.0;
      // corner studs
      float a = atan(p.y, p.x);
      float seg = 6.2831853 / 8.0;
      float aa = (floor(a / seg + 0.5)) * seg;
      vec2 vtx = vec2(cos(aa), sin(aa)) * 2.98;
      float stud = cover(sdCircle(p - vtx, 0.16));
      vec3 rgb = col * 0.10 * c + col * 2.4 * rim + col * 0.8 * frame + col * (0.55 * ic + 2.2 * icRim) + col * 2.0 * stud;
      rgb = mix(rgb, col * 0.03, cover(md / 1.0 * 1.55) * ic * 0.85);
      rgb += col * exp(-max(d, 0.0) / 0.6) * vGlow * (1.0 - c);
      o = vec4(rgb, max(c * 0.94, stud)); return;
    }
    if (sh == 9) { // crystal: a cut gem plus a small sibling, kind p.y, phase p.z
      float s = vParams.y > 1.5 ? 1.35 : (vParams.y > 0.5 ? 1.15 : 1.0);
      vec2 q = p / s;
      float g0 = sdRhombus(q - vec2(0.0, -0.05), vec2(0.5, 0.85));
      float g1 = sdRhombus(rot2(0.5) * (q - vec2(0.55, 0.42)), vec2(0.2, 0.36));
      float d = min(g0, g1) * s;
      float c = cover(d);
      float rim = c * (1.0 - smoothstep(0.08 - uPx, 0.08 + uPx, -d));
      // facets: a bright upper half, a darker lower half, a center ridge
      float inG0 = cover(g0 * s);
      float upper = step(q.y, -0.05) * inG0;
      float ridge = line(q.x, 0.025) * inG0 + line(q.y + 0.05, 0.025) * inG0;
      float pulse = 0.85 + 0.15 * sin(uTime * 2.4 + vParams.z * 6.28);
      vec3 rgb = col * (0.7 * c + 0.9 * upper + 2.4 * rim + 1.2 * ridge) * pulse + vec3(0.35) * rim;
      // sparkle so a crystal reads as treasure even when it is 4 pixels wide
      vec2 sp = abs(p - vec2(-0.2, -0.45) * s);
      float tw = 0.5 + 0.5 * sin(uTime * 3.1 + vParams.z * 17.0);
      float star = (exp(-sp.x * 26.0) * exp(-sp.y * 3.2) + exp(-sp.y * 26.0) * exp(-sp.x * 3.2)) * tw;
      rgb += mix(col, vec3(1.0), 0.6) * star * 1.4;
      rgb += col * exp(-max(d, 0.0) / 0.55) * vGlow * pulse * (1.0 - c);
      o = vec4(rgb, c); return;
    }
    if (sh == 10) { // watchtower: capture progress p.y (owner color), sweep angle p.z
      float r = length(p);
      float a = atan(p.y, p.x);
      float core = sdHex(rot2(uTime * 0.3) * p, 1.55);
      float c = cover(core);
      float rim = c * (1.0 - smoothstep(0.14 - uPx, 0.14 + uPx, -core));
      float inner = line(sdHex(rot2(-uTime * 0.5) * p, 0.8), 0.06) * c;
      float eye = cover(sdCircle(p, 0.32));
      // capture ring at radius 6: neutral dashes plus owner arc
      float rd = abs(r - 6.0) - 0.12;
      float ringC = cover(rd);
      float frac = fract((a / 6.2831853) + 0.25);
      float owned = step(frac, vParams.y);
      float dash = step(0.35, fract(a / 6.2831853 * 48.0));
      vec3 neutral = vec3(0.55, 0.5, 0.42);
      vec3 rgb = neutral * 0.18 * c + neutral * 1.8 * rim + col * 1.6 * inner + vec3(2.5, 2.2, 1.6) * eye;
      rgb += ringC * mix(neutral * 0.35 * dash, col * 2.4, owned);
      rgb += col * owned * exp(-max(rd, 0.0) / 0.5) * 0.6;
      // radar sweep: a fading wedge behind the sweep angle
      float da = mod(vParams.z - a, 6.2831853);
      float wedge = exp(-da * 2.2) * smoothstep(12.0, 2.0, r) * step(1.6, r);
      rgb += col * wedge * 0.10;
      float sweepLine = line(da, 0.02 / max(r, 0.5)) * smoothstep(12.0, 1.6, r) * step(1.6, r);
      rgb += col * sweepLine * 0.9;
      rgb += neutral * exp(-max(core, 0.0) / 0.8) * 0.25 * (1.0 - c);
      o = vec4(rgb, c * 0.95); return;
    }
    if (sh == 11) { // nuke marker: radius p.y, time left fraction p.z
      float R = vParams.y;
      float r = length(p);
      float a = atan(p.y, p.x);
      vec3 red = col;
      float pulse = 0.65 + 0.35 * sin(uTime * 14.0);
      float main = line(r - R, max(0.16, uPx));
      float dashR = line(r - (R + 1.3), max(0.1, uPx)) * step(0.5, fract(a / 6.2831853 * 36.0 + uTime * 0.6));
      float contract = line(r - R * vParams.z, max(0.14, uPx));
      float inside = 1.0 - smoothstep(R - uPx, R + uPx, r);
      float hatch = step(0.5, fract((p.x + p.y) * 0.35 + uTime * 0.8)) * inside;
      float cross = (line(p.x, max(0.06, uPx)) * step(1.5, abs(p.y)) + line(p.y, max(0.06, uPx)) * step(1.5, abs(p.x))) * step(r, R + 2.5);
      float ticks = line(r - (R - 0.9), 0.5) * line(fract(a / 6.2831853 * 12.0 + 0.5) - 0.5, 0.03);
      vec3 rgb = red * (main * 3.0 * pulse + dashR * 1.6 + contract * 2.4 + hatch * 0.035 + inside * 0.03 + cross * 0.9 + ticks * 1.5);
      rgb += red * exp(-abs(r - R) / 1.4) * 0.35 * pulse;
      o = vec4(rgb, 0.0); return;
    }
    if (sh == 12) { // box: half extents p.yz, premultiplied fill
      float d = sdBox(p, vParams.yz);
      float c = cover(d);
      o = vec4(col * c * vColor.a, c * vColor.a); return;
    }
    if (sh == 14) { // glowing disc: radius p.y
      float d = sdCircle(p, vParams.y);
      float c = cover(d);
      float core = cover(sdCircle(p, vParams.y * 0.55));
      vec3 rgb = col * c * 1.5 + vec3(1.0) * core * length(col) * 0.8;
      rgb += col * exp(-max(d, 0.0) / max(vParams.y * 1.2, 0.2)) * vGlow * (1.0 - c);
      o = vec4(rgb * vColor.a, 0.0); return;
    }
    if (sh == 15) { // 4 point flare
      vec2 q = abs(p) / vSize.x;
      float f = exp(-q.x * 30.0) * exp(-q.y * 3.5) + exp(-q.y * 30.0) * exp(-q.x * 3.5);
      f += exp(-dot(q, q) * 40.0) * 1.5;
      o = vec4(col * f * vColor.a, 0.0); return;
    }
    o = vec4(0.0);
  }`;

  // Ground: map background, grid, ring borders, territory tint, ring watermark, scorch.
  const GROUND_FS = `#version 300 es
  precision highp float;
  uniform vec2 uCam; uniform float uPpu; uniform vec2 uRes; uniform float uDpr; uniform float uTime;
  uniform vec3 uTeam[4];
  uniform vec3 uRingBase[4]; uniform vec3 uRingLine[4]; uniform vec3 uVoid;
  uniform vec4 uBunk[16]; uniform int uBunkN;
  uniform vec4 uScorch[64]; uniform int uScorchN;
  uniform vec4 uNuke; // x, y, shock radius, strength
  out vec4 o;
  ${SDF}
  float gridLine(float w, float spacing, float pxPerUnit, float widthPx){
    float d = abs(fract(w / spacing + 0.5) - 0.5) * spacing * pxPerUnit;
    return 1.0 - smoothstep(widthPx * 0.5, widthPx * 0.5 + 1.0, d);
  }
  void main(){
    float pp = uPpu * uDpr; // device px per world unit
    vec2 w = uCam + vec2(gl_FragCoord.x - uRes.x * 0.5, uRes.y * 0.5 - gl_FragCoord.y) / pp;
    if (uNuke.w > 0.0) {
      vec2 d = w - uNuke.xy; float r = length(d);
      float wave = exp(-pow((r - uNuke.z) / 2.5, 2.0));
      w -= d / max(r, 1e-3) * wave * uNuke.w * 1.4;
    }
    float cd = max(abs(w.x - 100.0), abs(w.y - 100.0));
    if (cd > 100.0) {
      float dots = gridLine(w.x, 10.0, pp, 1.2 * uDpr) * gridLine(w.y, 10.0, pp, 1.2 * uDpr);
      float edge = exp(-(cd - 100.0) / 3.0);
      o = vec4(uVoid + vec3(0.02, 0.04, 0.08) * dots + uRingLine[0] * edge * 0.12, 1.0); return;
    }
    int ring = cd < 20.0 ? 3 : (cd < 45.0 ? 2 : (cd < 70.0 ? 1 : 0));
    vec3 base = uRingBase[ring];
    // pull the eye inward: slightly lighter toward the center
    base *= 1.0 + 0.35 * (1.0 - cd / 100.0);

    // territory: soft team tint around bunkers
    vec3 terr = vec3(0.0); float tw = 0.0;
    for (int i = 0; i < 16; i++) {
      if (i >= uBunkN) break;
      vec4 b = uBunk[i];
      float dd = distance(w, b.xy);
      float inf = exp(-dd * dd / (2.0 * 15.0 * 15.0));
      terr += uTeam[int(b.z)] * inf; tw += inf;
    }
    tw = min(tw, 1.0);
    base += terr * 0.02;

    vec3 lc = mix(uRingLine[ring], terr / max(tw, 1e-3), tw * 0.55);
    float minorFade = smoothstep(5.0, 14.0, 2.0 * uPpu);
    float g2 = max(gridLine(w.x, 2.0, pp, 1.0 * uDpr), gridLine(w.y, 2.0, pp, 1.0 * uDpr)) * minorFade;
    float g10 = max(gridLine(w.x, 10.0, pp, 1.4 * uDpr), gridLine(w.y, 10.0, pp, 1.4 * uDpr));
    float node = gridLine(w.x, 10.0, pp, 4.0 * uDpr) * gridLine(w.y, 10.0, pp, 4.0 * uDpr);
    vec3 col = base + lc * (g2 * 0.025 + g10 * 0.075 + node * 0.3);

    // ring watermark: the unit shape each ring's bunkers spawn, very faint
    vec2 cell = (fract((w - 5.0) / 10.0) - 0.5) * 10.0;
    float md; float ud = unitSDF(ring, rot2(-0.7853) * cell / 1.6, 0.0, md) * 1.6;
    float wm = 1.0 - smoothstep(0.0, 1.5 / pp + 0.04, abs(ud));
    col += uRingLine[ring] * wm * 0.035 * smoothstep(4.0, 9.0, uPpu);

    // ring borders: bright core line, an inner dashed rail, wide soft glow
    for (int i = 0; i < 4; i++) {
      float B = i == 0 ? 100.0 : (i == 1 ? 70.0 : (i == 2 ? 45.0 : 20.0));
      float dist = abs(cd - B);
      float px = dist * pp;
      float core = 1.0 - smoothstep(0.9 * uDpr, 2.2 * uDpr, px);
      float along = abs(w.x - 100.0) > abs(w.y - 100.0) ? w.y : w.x;
      float rail = (1.0 - smoothstep(0.5 * uDpr, 1.5 * uDpr, abs(cd - (B - 1.1)) * pp)) * step(0.5, fract(along / 2.0));
      float glow = exp(-px / (7.0 * uDpr)) * 0.35 + exp(-px / (36.0 * uDpr)) * 0.06;
      col += uRingLine[i] * (core * 2.2 + rail * 0.4 + glow);
    }

    // scorch marks from deaths and shell impacts
    for (int i = 0; i < 64; i++) {
      if (i >= uScorchN) break;
      vec4 s = uScorch[i];
      float dd = distance(w, s.xy);
      col *= 1.0 - s.w * 0.75 * (1.0 - smoothstep(s.z * 0.3, s.z, dd));
    }
    o = vec4(col, 1.0);
  }`;

  const FULL_VS = `#version 300 es
  layout(location=0) in vec2 aCorner;
  out vec2 vUv;
  void main(){ vUv = aCorner * 0.5 + 0.5; gl_Position = vec4(aCorner, 0.0, 1.0); }`;

  // 13 tap downsample (Jimenez, "Next generation post processing in Call of Duty", 2014)
  const DOWN_FS = `#version 300 es
  precision highp float;
  in vec2 vUv; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uThreshold; uniform int uPrefilter;
  out vec4 o;
  vec3 s(vec2 off){ return texture(uTex, vUv + off * uTexel).rgb; }
  void main(){
    vec3 a = s(vec2(-2, 2)), b = s(vec2(0, 2)), c = s(vec2(2, 2));
    vec3 d = s(vec2(-2, 0)), e = s(vec2(0, 0)), f = s(vec2(2, 0));
    vec3 g = s(vec2(-2, -2)), h = s(vec2(0, -2)), i = s(vec2(2, -2));
    vec3 j = s(vec2(-1, 1)), k = s(vec2(1, 1)), l = s(vec2(-1, -1)), m = s(vec2(1, -1));
    vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
    if (uPrefilter == 1) {
      float br = max(col.r, max(col.g, col.b));
      float knee = uThreshold * 0.6;
      float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
      soft = soft * soft / (4.0 * knee + 1e-4);
      float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
      col *= contrib;
      col = min(col, vec3(40.0));
    }
    o = vec4(col, 1.0);
  }`;

  const UP_FS = `#version 300 es
  precision highp float;
  in vec2 vUv; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uScatter;
  out vec4 o;
  void main(){
    vec3 c = vec3(0.0);
    c += texture(uTex, vUv + vec2(-1, 1) * uTexel).rgb;
    c += texture(uTex, vUv + vec2(0, 1) * uTexel).rgb * 2.0;
    c += texture(uTex, vUv + vec2(1, 1) * uTexel).rgb;
    c += texture(uTex, vUv + vec2(-1, 0) * uTexel).rgb * 2.0;
    c += texture(uTex, vUv).rgb * 4.0;
    c += texture(uTex, vUv + vec2(1, 0) * uTexel).rgb * 2.0;
    c += texture(uTex, vUv + vec2(-1, -1) * uTexel).rgb;
    c += texture(uTex, vUv + vec2(0, -1) * uTexel).rgb * 2.0;
    c += texture(uTex, vUv + vec2(1, -1) * uTexel).rgb;
    o = vec4(c / 16.0 * uScatter, 1.0);
  }`;

  const COMP_FS = `#version 300 es
  precision highp float;
  in vec2 vUv; uniform sampler2D uScene; uniform sampler2D uBloom;
  uniform float uBloomK; uniform float uExposure; uniform float uFlash; uniform vec3 uFlashCol; uniform float uTime; uniform vec2 uRes;
  out vec4 o;
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main(){
    vec2 c = vUv - 0.5;
    float ca = dot(c, c) * 0.0035;
    vec3 sc;
    sc.r = texture(uScene, vUv - c * ca * 2.0).r;
    sc.g = texture(uScene, vUv).g;
    sc.b = texture(uScene, vUv + c * ca * 2.0).b;
    vec3 bl = texture(uBloom, vUv).rgb;
    vec3 col = sc + bl * uBloomK + uFlashCol * uFlash;
    col = aces(col * uExposure);
    float vig = smoothstep(1.05, 0.25, length(c * vec2(1.0, 0.85)));
    col *= mix(0.62, 1.0, vig);
    col = pow(col, vec3(1.0 / 2.2));
    col += (hash(vUv * uRes + fract(uTime) * 91.0) - 0.5) * 0.018;
    o = vec4(col, 1.0);
  }`;

  // ------------------------------------------------------------- GL helpers
  function compile(gl, type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      throw new Error('shader: ' + log + '\n' + src.split('\n').map((l, i) => i + 1 + ': ' + l).join('\n').slice(0, 4000));
    }
    return s;
  }
  function program(gl, vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      const name = info.name.replace(/\[0\]$/, '');
      u[name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }
  function target(gl, w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  // --------------------------------------------------------------- renderer
  function Renderer(canvas, cssW, cssH, dpr) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 not available');
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const W = canvas.width, H = canvas.height;
    const shapes = program(gl, VS, FS);
    const ground = program(gl, FULL_VS, GROUND_FS);
    const down = program(gl, FULL_VS, DOWN_FS);
    const up = program(gl, FULL_VS, UP_FS);
    const comp = program(gl, FULL_VS, COMP_FS);

    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    const vaoFull = gl.createVertexArray();
    gl.bindVertexArray(vaoFull);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const inst = gl.createBuffer();
    const vaoInst = gl.createVertexArray();
    gl.bindVertexArray(vaoInst);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, inst);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 64, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);

    const scene = target(gl, W, H);
    const mips = [];
    let mw = W, mh = H;
    for (let i = 0; i < 7; i++) {
      mw = Math.max(1, Math.floor(mw / 2)); mh = Math.max(1, Math.floor(mh / 2));
      mips.push(target(gl, mw, mh));
    }

    let buf = new Float32Array(16 * 65536);
    let n = 0;
    function push(x, y, sx, sy, rot, shape, glow, c, a, p1, p2, p3) {
      if ((n + 1) * 16 > buf.length) { const nb = new Float32Array(buf.length * 2); nb.set(buf); buf = nb; }
      const o = n * 16;
      buf[o] = x; buf[o + 1] = y; buf[o + 2] = sx; buf[o + 3] = sy;
      buf[o + 4] = rot; buf[o + 5] = shape; buf[o + 6] = glow; buf[o + 7] = 0;
      buf[o + 8] = c[0]; buf[o + 9] = c[1]; buf[o + 10] = c[2]; buf[o + 11] = a;
      buf[o + 12] = 0; buf[o + 13] = p1 || 0; buf[o + 14] = p2 || 0; buf[o + 15] = p3 || 0;
      n++;
    }

    function fullscreen() { gl.bindVertexArray(vaoFull); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

    function frame(cam, groundU, post) {
      // 1. ground
      gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      gl.useProgram(ground.p);
      const U = ground.u;
      gl.uniform2f(U.uCam, cam.x, cam.y); gl.uniform1f(U.uPpu, cam.ppu); gl.uniform2f(U.uRes, W, H);
      gl.uniform1f(U.uDpr, dpr); gl.uniform1f(U.uTime, cam.time);
      gl.uniform3fv(U.uTeam, COL.team.flat());
      gl.uniform3fv(U.uRingBase, COL.ringBase.flat());
      gl.uniform3fv(U.uRingLine, COL.ringLine.flat());
      gl.uniform3fv(U.uVoid, COL.void);
      const bk = new Float32Array(64); groundU.bunkers.slice(0, 16).forEach((b, i) => bk.set([b.x, b.y, b.team, 0], i * 4));
      gl.uniform4fv(U.uBunk, bk); gl.uniform1i(U.uBunkN, Math.min(16, groundU.bunkers.length));
      const sc = new Float32Array(256); groundU.scorch.slice(0, 64).forEach((s, i) => sc.set(s, i * 4));
      gl.uniform4fv(U.uScorch, sc); gl.uniform1i(U.uScorchN, Math.min(64, groundU.scorch.length));
      gl.uniform4fv(U.uNuke, groundU.nuke || [0, 0, 0, 0]);
      fullscreen();

      // 2. instanced shapes
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(shapes.p);
      const V = shapes.u;
      gl.uniform2f(V.uCam, cam.x, cam.y); gl.uniform1f(V.uPpu, cam.ppu); gl.uniform2f(V.uView, cssW, cssH);
      gl.uniform1f(V.uPx, 1 / (cam.ppu * dpr)); gl.uniform1f(V.uTime, cam.time);
      gl.uniform1f(V.uFill, cam.ppu < 10 ? 0.75 : cam.ppu < 16 ? 0.5 : 0.36);
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, n * 16), gl.DYNAMIC_DRAW);
      gl.bindVertexArray(vaoInst);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      const drawn = n;
      n = 0;

      // 3. bloom
      gl.disable(gl.BLEND);
      gl.useProgram(down.p);
      let src = scene;
      for (let i = 0; i < mips.length; i++) {
        const m = mips[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb);
        gl.viewport(0, 0, m.w, m.h);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex);
        gl.uniform1i(down.u.uTex, 0);
        gl.uniform2f(down.u.uTexel, 1 / src.w, 1 / src.h);
        gl.uniform1f(down.u.uThreshold, post.threshold);
        gl.uniform1i(down.u.uPrefilter, i === 0 ? 1 : 0);
        fullscreen();
        src = m;
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(up.p);
      for (let i = mips.length - 1; i > 0; i--) {
        const from = mips[i], to = mips[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
        gl.viewport(0, 0, to.w, to.h);
        gl.bindTexture(gl.TEXTURE_2D, from.tex);
        gl.uniform1i(up.u.uTex, 0);
        gl.uniform2f(up.u.uTexel, 1 / from.w, 1 / from.h);
        gl.uniform1f(up.u.uScatter, post.scatter);
        fullscreen();
      }
      gl.disable(gl.BLEND);

      // 4. composite
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.useProgram(comp.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, scene.tex);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mips[0].tex);
      gl.uniform1i(comp.u.uScene, 0); gl.uniform1i(comp.u.uBloom, 1);
      gl.uniform1f(comp.u.uBloomK, post.bloom); gl.uniform1f(comp.u.uExposure, post.exposure);
      gl.uniform1f(comp.u.uFlash, post.flash || 0); gl.uniform3fv(comp.u.uFlashCol, post.flashCol || [1, 1, 1]);
      gl.uniform1f(comp.u.uTime, cam.time); gl.uniform2f(comp.u.uRes, W, H);
      fullscreen();
      gl.activeTexture(gl.TEXTURE0);
      return drawn;
    }

    return { gl, push, frame, W, H };
  }

  window.ZCRender = { Renderer, S, COL, HEX };
})();
