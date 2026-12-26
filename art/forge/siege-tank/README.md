# Forge Howitzer

An original six-wheeled gun carrier. It digs in by swinging two short, thick legs out behind it, kneeling on its
suspension and dropping a front blade, then raises and extends the gun. Everything is made by scripts, so every
file in `public/forge/siege-tank/` can be rebuilt. No downloaded models, textures or sounds are used.

Needs Python 3.13 with `pip install bpy pillow numpy scipy` (Blender 5.3 as a module; a normal Blender in
background mode also works for the first two).

| Script | Makes |
| --- | --- |
| `build.py --size 2048` | `howitzer.glb` (parts at 3 detail levels, deploy animation) and the three baked maps. `--no-bake` updates only the model |
| `smoke.py blast`, `puff` | Fire and smoke flipbooks from a small fluid simulation. `GRID=84` sets the resolution |
| `flash.py` | The muzzle flash sheet |
| `ground.py` | Four scorch marks, a tire track and cracks |
| `preview.py out p...` | Clay previews at deploy amounts p from 0 to 1 |
| `check.py` | Lists ground contact and intersecting parts through the whole transform |

`kit.py` has the modeling helpers, `model.py` the parts, `surface.py` the materials, and `pose.py` the transform.

`bombard.py` is the armor of the Knight Howitzer, a [special skin](../../../docs/visuals/skins.md#special-skins). It
replaces the parts that look different and says which colors its materials have. Wheels, legs and movements stay the same.
`build.py bombard`, `check.py bombard` and `preview.py out p... --armor bombard` work on it; its files begin with its
name, and its maps are saved at half the size they are baked at. After changing `model.py`, `kit.py` or `surface.py`,
build both.

The whole transform is a function of one number, 0 packed to 1 deployed. The simulation owns that number
(`Unit.siege`), so an order that interrupts the transform just runs it backwards and nothing can pop.
The renderer is in `src/render/three/forge/siege/`; its look numbers are in `look.ts`, gameplay numbers in `SIEGE`
in `src/config.ts`.
