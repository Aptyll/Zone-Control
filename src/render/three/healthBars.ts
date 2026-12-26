import {
  DynamicDrawUsage, BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, Vector4,
} from 'three';
import { WORDS, type Words } from '../words';
import { rgb } from './layers';
import { STYLE3D as S } from './style';

/**
 * Health and progress bars in one draw call. Each bar is laid out in whole device pixels, so its frame and
 * dividers stay equally sharp at every zoom and never shimmer while the unit under it walks.
 */
export class BarLayer {
  readonly mesh: Mesh;
  private at: InstancedBufferAttribute; // anchor in the world, opacity
  private box: InstancedBufferAttribute; // width, height, frame, sections
  private level: InstancedBufferAttribute; // filled share, share before the last damage
  private color: InstancedBufferAttribute;
  private view = { value: new Vector2(1, 1) };
  private words = { value: Array.from({ length: WORDS.most }, () => new Vector4()) }; // left, bottom, right, top, from the lower left
  private fade = { value: 1 };
  private n = 0;
  private dpr = 1;

  constructor(readonly capacity: number) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    const make = (name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * size), size);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.at = make('iAt', 4);
    this.box = make('iBox', 4);
    this.level = make('iLevel', 2);
    this.color = make('iColor', 3);
    g.instanceCount = 0;
    const B = S.healthBar;
    const num = (x: number) => x.toFixed(4);
    const vec = (hex: string) => rgb(hex).map(num).join(', ');
    const mat = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: { uView: this.view, uWords: this.words, uFade: this.fade },
      vertexShader: /* glsl */ `
        attribute vec4 iAt;
        attribute vec4 iBox;
        attribute vec2 iLevel;
        attribute vec3 iColor;
        uniform vec2 uView;
        varying vec2 vPx;
        varying vec4 vBox;
        varying vec2 vLevel;
        varying vec4 vColor;
        void main() {
          vec4 c = projectionMatrix * viewMatrix * vec4(iAt.xyz, 1.0);
          vec2 size = iBox.xy + 2.0 * iBox.z;
          vec2 corner = floor((c.xy * 0.5 + 0.5) * uView - size * 0.5 + 0.5);
          vPx = position.xy * size;
          gl_Position = vec4((corner + vPx) / uView * 2.0 - 1.0, 0.0, 1.0);
          vBox = iBox;
          vLevel = iLevel;
          vColor = vec4(iColor, iAt.w);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec4 uWords[${WORDS.most}];
        uniform float uFade;
        varying vec2 vPx;
        varying vec4 vBox;
        varying vec2 vLevel;
        varying vec4 vColor;
        void main() {
          float line = vBox.z;
          vec2 p = vPx - line;                        // inside the frame, from the lower left
          vec2 size = vBox.xy;
          // rounded outline
          vec2 mid = size * 0.5 + line;
          float r = min(mid.y * ${num(B.round)}, mid.y);
          vec2 q = abs(vPx - mid) - mid + r;
          float edge = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
          float inside = line > 0.0 ? clamp(0.5 - edge, 0.0, 1.0) : 1.0;
          float up = clamp(p.y / size.y, 0.0, 1.0);
          float body = line > 0.0 ? clamp(0.5 - (edge + line), 0.0, 1.0) : 1.0;
          // empty part: a dark tint of the fill, a little deeper at the top like an inset groove
          vec3 col = vColor.rgb * ${num(B.track)} * (1.0 - 0.45 * up);
          float lost = clamp(vLevel.y * size.x - p.x, 0.0, 1.0);
          col = mix(col, vec3(${vec(B.lost)}), lost);
          float fill = clamp(vLevel.x * size.x - p.x, 0.0, 1.0);
          vec3 paint = vColor.rgb * mix(${num(B.bottom)}, 1.0, smoothstep(0.0, 0.55, up));
          paint = mix(paint, vec3(1.0), ${num(B.sheen)} * step(0.62, up));
          col = mix(col, paint, fill);
          // dividers
          if (vBox.w > 1.0) {
            float w = size.x / vBox.w;
            float k = floor(p.x / w + 0.5);
            if (k > 0.5 && k < vBox.w - 0.5 && abs(p.x - floor(k * w) - 0.5 * line) < 0.5 * line) col *= ${num(B.divider)};
          }
          col = mix(vec3(${vec(B.frame)}), col, body);
          // no bar runs through the words of the HUD
          float open = 1.0;
          for (int i = 0; i < ${WORDS.most}; i++) {
            vec2 away = max(max(uWords[i].xy - gl_FragCoord.xy, gl_FragCoord.xy - uWords[i].zw), 0.0);
            open = min(open, smoothstep(0.0, uFade, length(away)));
          }
          gl_FragColor = vec4(col, vColor.a * open * inside * mix(${num(B.frameAlpha)}, 1.0, body));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }

  begin(width: number, height: number, dpr: number, words: readonly Words[]): void {
    this.n = 0;
    this.view.value.set(width, height);
    this.dpr = dpr;
    this.fade.value = WORDS.fade * dpr;
    this.words.value.forEach((v, i) => {
      const w = words[i];
      if (w) v.set(w.left * dpr, height - w.bottom * dpr, w.right * dpr, height - w.top * dpr);
      else v.setScalar(-1e6);
    });
  }

  /**
   * Centers a bar on a world point. `width` and `height` are in CSS pixels. `before` is the level that a pale
   * strip still shows after damage. A bar wide enough for it is divided into `sections`.
   */
  add(x: number, y: number, z: number, width: number, height: number, level: number, before: number, col: readonly number[], alpha: number, framed = true, sections = 1): void {
    if (this.n >= this.capacity) return;
    const k = this.n * 4;
    const w = Math.max(2, Math.round(width * this.dpr));
    const h = Math.max(1, Math.round(height * this.dpr));
    const at = this.at.array as Float32Array;
    const box = this.box.array as Float32Array;
    at[k] = x; at[k + 1] = y; at[k + 2] = z; at[k + 3] = alpha;
    box[k] = w; box[k + 1] = h;
    box[k + 2] = framed ? Math.max(1, Math.round(S.healthBar.framePx * this.dpr)) : 0;
    box[k + 3] = framed && width / sections >= S.healthBar.sectionPx ? sections : 1;
    // a living unit always keeps a visible sliver
    this.level.setXY(this.n, level > 0 ? Math.max(level, 1.5 / w) : 0, before);
    this.color.setXYZ(this.n, col[0], col[1], col[2]);
    this.n++;
  }

  end(): void {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    for (const a of [this.at, this.box, this.level, this.color]) {
      a.clearUpdateRanges();
      if (!this.n) continue;
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
