import { BufferGeometry, InstancedBufferAttribute, InstancedMesh, type Material } from 'three';
import { PieceLayer } from './pieces';
import type { RigLayer } from './rig';
import { ARENA } from './style';

const G = ARENA.ghost;

/** The same points with room for copies of their own, so a second layer costs no memory on the graphics card. */
function share(g: BufferGeometry): BufferGeometry {
  const out = new BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) if (!(a instanceof InstancedBufferAttribute)) out.setAttribute(name, a);
  return out;
}

/** Turns the material of the real building into a see-through one in a single color, given as the team color. */
function clear(m: Material): Material {
  const own = m.onBeforeCompile;
  m.transparent = true;
  m.onBeforeCompile = (s, gl) => {
    own.call(m, s, gl);
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
      float seen = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
      outgoingLight = mix(outgoingLight, vTeam.rgb * (${G.base.toFixed(3)} + ${G.shine.toFixed(3)} * seen), ${G.tint.toFixed(3)});
      diffuseColor.a = vTeam.a;
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'arena-ghost';
  return m;
}

/**
 * Buildings of one type that do not stand yet: the one at the mouse, and those a Builder is on its way to. They have the
 * shape of the real ones.
 *
 * They are drawn twice. The first time only fills in how far away they are, so that the second time shows just the front
 * of a building and not everything inside it.
 */
export class GhostLayer extends PieceLayer {
  readonly under: InstancedMesh;

  constructor(rig: RigLayer, capacity: number) {
    super(share(rig.mesh.geometry), clear(rig.paint()), capacity, false);
    const depth = clear(rig.paint());
    depth.colorWrite = false;
    this.under = new InstancedMesh(this.mesh.geometry, depth, capacity);
    this.under.instanceMatrix = this.mesh.instanceMatrix;
    this.under.frustumCulled = false;
    this.under.renderOrder = G.order;
    this.mesh.renderOrder = G.order + 0.1;
    this.mesh.add(this.under);
  }

  end(): void {
    super.end();
    this.under.count = this.mesh.count;
  }
}
