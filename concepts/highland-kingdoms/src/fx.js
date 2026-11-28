// Instanced effect layers. Each layer is one draw call no matter how many items it holds.
import * as THREE from 'three';

function dyn(geo, name, size, cap) {
  const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size);
  a.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute(name, a);
  return a;
}

/** Camera-facing soft sprites. shape 0 soft dot, 1 ring, 2 dust puff. */
export class SpriteLayer {
  constructor(cap, additive) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = dyn(g, 'aPos', 3, cap); this.size = dyn(g, 'aSize', 1, cap);
    this.col = dyn(g, 'aColor', 4, cap); this.shape = dyn(g, 'aShape', 1, cap);
    g.instanceCount = 0;
    this.geo = g; this.cap = cap; this.n = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec3 aPos; attribute float aSize; attribute vec4 aColor; attribute float aShape;
        varying vec2 vUv; varying vec4 vC; varying float vS;
        void main(){ vUv = position.xy; vC = aColor; vS = aShape;
          vec4 mv = viewMatrix * vec4(aPos, 1.); mv.xy += position.xy * aSize; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying vec4 vC; varying float vS;
        void main(){ float r = length(vUv); float a;
          if (vS < .5) a = exp(-r * r * 4.);
          else if (vS < 1.5) a = smoothstep(.16, 0., abs(r - .7)) * (1. - smoothstep(.85, 1., r));
          else { float n = sin(atan(vUv.y, vUv.x) * 5. + vC.a * 20.) * .08; a = smoothstep(1., .35, r + n); }
          if (a < .003) discard;
          gl_FragColor = vec4(vC.rgb, a * min(1., vC.a)); }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
  }
  begin() { this.n = 0; }
  push(x, y, z, size, r, g, b, a, shape = 0) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.pos.array.set([x, y, z], i * 3); this.size.array[i] = size;
    this.col.array.set([r, g, b, a], i * 4); this.shape.array[i] = shape;
  }
  end() {
    this.geo.instanceCount = this.n;
    for (const a of [this.pos, this.size, this.col, this.shape]) a.needsUpdate = true;
  }
}

/** Camera-facing ribbons between two points: arrow trails and arcane bolts. Additive. */
export class StreakLayer {
  constructor(cap) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = dyn(g, 'aA', 3, cap); this.b = dyn(g, 'aB', 3, cap);
    this.col = dyn(g, 'aColor', 4, cap); this.w = dyn(g, 'aWidth', 1, cap);
    g.instanceCount = 0;
    this.geo = g; this.cap = cap; this.n = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec3 aA; attribute vec3 aB; attribute vec4 aColor; attribute float aWidth;
        varying vec2 vUv; varying vec4 vC;
        void main(){ vUv = position.xy; vC = aColor;
          vec3 p = mix(aA, aB, position.x);
          vec3 dir = normalize(aB - aA + 1e-5);
          vec3 side = normalize(cross(dir, cameraPosition - p));
          p += side * position.y * aWidth;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
      fragmentShader: `varying vec2 vUv; varying vec4 vC;
        void main(){ float a = pow(vUv.x, 1.6) * (1. - abs(vUv.y)); gl_FragColor = vec4(vC.rgb * a * vC.a, 1.); }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }
  begin() { this.n = 0; }
  push(a, b, w, r, g, bl, al) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.a.array.set(a, i * 3); this.b.array.set(b, i * 3); this.w.array[i] = w;
    this.col.array.set([r, g, bl, al], i * 4);
  }
  end() {
    this.geo.instanceCount = this.n;
    for (const x of [this.a, this.b, this.col, this.w]) x.needsUpdate = true;
  }
}

/** Small health bars that always face the camera, tinted with the team color. */
export class BarLayer {
  constructor(cap) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = dyn(g, 'aPos', 3, cap); this.dim = dyn(g, 'aDim', 2, cap);
    this.hp = dyn(g, 'aHp', 1, cap); this.col = dyn(g, 'aColor', 3, cap);
    g.instanceCount = 0;
    this.geo = g; this.cap = cap; this.n = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false,
      vertexShader: `attribute vec3 aPos; attribute vec2 aDim; attribute float aHp; attribute vec3 aColor;
        varying vec2 vUv; varying float vHp; varying vec3 vC; varying vec2 vDim;
        void main(){ vUv = position.xy + .5; vHp = aHp; vC = aColor; vDim = aDim;
          vec4 mv = viewMatrix * vec4(aPos, 1.); mv.xy += position.xy * aDim; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec2 vUv; varying float vHp; varying vec3 vC; varying vec2 vDim;
        void main(){
          vec2 px = vUv * vDim; float bw = min(vDim.y * .22, .07);
          bool border = px.x < bw || px.y < bw || px.x > vDim.x - bw || px.y > vDim.y - bw;
          float fx = (px.x - bw) / (vDim.x - bw * 2.);
          vec3 c = fx < vHp ? vC * (.85 + .3 * vUv.y) : vec3(.11, .09, .08);
          if (border) c = vec3(.05, .04, .035);
          gl_FragColor = vec4(c, .92); }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }
  begin() { this.n = 0; }
  push(x, y, z, w, h, hp, c) {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.pos.array.set([x, y, z], i * 3); this.dim.array.set([w, h], i * 2);
    this.hp.array[i] = hp; this.col.array.set([c.r, c.g, c.b], i * 3);
  }
  end() {
    this.geo.instanceCount = this.n;
    for (const a of [this.pos, this.dim, this.hp, this.col]) a.needsUpdate = true;
  }
}
