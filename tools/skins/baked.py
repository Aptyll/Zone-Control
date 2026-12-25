"""Measures how the materials in the baked textures of the unit models changed, because skins are painted by them.

    python3 tools/skins/baked.py HEAD~1             all units, next to the files of an earlier version in git
    python3 tools/skins/baked.py HEAD~1 howitzer    one of them

Run it after a model was exported again. dress() in src/render/three/forge/skins/dress.ts tells plate, trim, cloth and
paint apart with the limits in `Baked`, and divides by the average `light` of each. When an average moves by more than a
few percent, change the number there by the same share. Needs numpy and Pillow.
"""
import io, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
UNITS, SIEGE = 'public/forge/units', 'public/forge/siege-tank'
SOLDIERS = ['trooper', 'raider', 'brute', 'sniper', 'builder']


def limits(name):
    """Read from dress.ts, so that they are written down once."""
    text = re.search(rf'const {name}: Baked = {{(.*?)}};', (ROOT / 'src/render/three/forge/skins/dress.ts').read_text()).group(1)
    return {k: [float(x) for x in v.split(',')] for k, v in re.findall(r'(\w+): \[(.*?)\]', text)}


def picture(path, version):
    data = subprocess.run(['git', 'show', f'{version}:{path}'], cwd=ROOT, check=True, capture_output=True).stdout if version else (ROOT / path).read_bytes()
    return np.asarray(Image.open(io.BytesIO(data))).astype(np.float32) / 255


def step(edge, x):
    t = np.clip((x - edge[0]) / (edge[1] - edge[0]), 0, 1)
    return t * t * (3 - 2 * t)


def materials(color, paint, rough, metal, b):
    """Share, light and roughness of each material, by the same steps as dress() in the shader."""
    linear = np.where(color <= 0.04045, color / 12.92, ((color + 0.055) / 1.055) ** 2.4)
    light = linear @ np.array([0.3, 0.55, 0.15], np.float32)
    bare = 1 - paint
    plate = step(b['plateMetal'], metal) * step(b['plateLight'], light) * bare
    trim = step(b['trimLight'], light) * (bare - plate)
    return [(w.mean(), (light * w).sum() / w.sum(), (rough * w).sum() / w.sum()) for w in (plate, trim, bare - plate - trim, paint)]


def unit(name, textures, version):
    if name == 'howitzer':
        c, m = picture(f'{SIEGE}/color.webp', version), picture(f'{SIEGE}/orm.webp', version)
        # alpha from 0.5 to 1 is how much of it is paint
        return materials(c[..., :3], np.clip(c[..., 3] * 2 - 1, 0, 1), m[..., 1], m[..., 2], limits('HOWITZER'))
    c, m = (picture(f'{UNITS}/{name}_{textures}_{k}.webp', version) for k in 'am')
    return materials(c[..., :3], m[..., 0], m[..., 1], m[..., 2], limits('SOLDIER'))


def main():
    version, *names = sys.argv[1:] or ['HEAD']
    for name in names or [*SOLDIERS, 'howitzer']:
        for textures in ('',) if name == 'howitzer' else ('0', '1'):
            print(name, {'': '', '0': 'up close', '1': 'from far away'}[textures])
            for what, a, b in zip(('plate', 'trim', 'cloth', 'paint'), unit(name, textures, version), unit(name, textures, None)):
                print(f'  {what:6s} share {a[0]:.3f} to {b[0]:.3f}, light {a[1]:.3f} to {b[1]:.3f} ({b[1] / a[1] - 1:+.0%}), rough {a[2]:.2f} to {b[2]:.2f}')


main()
