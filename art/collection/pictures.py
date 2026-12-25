"""Profile pictures. python pictures.py [name ...] [--res 512] [--spp 96] [--out folder]
Writes public/forge/pictures/<name>.webp. Without names it makes all of them. Buildings need their shapes first:
npx tsx tools/building-shapes.ts /tmp/shapes

A picture is a full square, but the game cuts the corners off, so keep the subject away from them. It has to read at 24
pixels: one big shape, seen from close by, lighter than what is behind it. scene.py has what they all share.
"""
import argparse, os
from arena import PLACES, THINGS, place, thing
from insignia import INSIGNIA, badge
from scene import HERE
from soldiers import GEAR, SOLDIERS, gear, soldier

OUT = os.path.normpath(os.path.join(HERE, '../../public/forge/pictures'))
KINDS = ((SOLDIERS, soldier), (GEAR, gear), (PLACES, place), (THINGS, thing), (INSIGNIA, badge))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--res', type=int, default=512)
    ap.add_argument('--spp', type=int, default=96); ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    make = {name: f for table, f in KINDS for name in table}
    os.makedirs(a.out, exist_ok=True)
    for name in a.names or make:
        f = f'{a.out}/{name}.webp'
        make[name](name, a.res, a.spp).save(f, quality=90, method=6)
        print('DONE', f, os.path.getsize(f), flush=True)


main()
