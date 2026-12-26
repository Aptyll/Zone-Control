"""What a battle leaves on the buildings in the selection panel: soot, gouges and dents, and smoke stains above the openings.

    npx tsx tools/building-shapes.ts /tmp/shapes          (in the repository: the shapes the game itself builds)
    python scars.py [name ...] [--shapes /tmp/shapes] [--res 384] [--spp 48] [--out folder]

The marks are made and saved like those of the soldiers (../units/scars.py), in the light of portrait.py.
"""
import argparse, importlib.util, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../units'))
import bpy
import numpy as np
from mathutils import Vector
from PIL import Image
import portrait, preview, scars


def beside(name):
    """The script of this name in this folder. Those of the units have the same names."""
    spec = importlib.util.spec_from_file_location(f'building_{name}', os.path.join(HERE, f'{name}.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# as in ../units/scars.py, in heights of the picture. Smoke stains (smear) begin at an opening and go up
WALLS = [
    ('scrapes', 120, 5), ('gouge', (.27, .345), (.43, .290), .008, .12), ('hole', .160, .640, .050, .24), ('gouge', (.55, .485), (.72, .41), .008, .18), ('burst', .355, .795, .22, .30, .06),
    ('hole', .690, .335, .055, .42), ('smear', (.66, .37), (.47, .27), .085, .38, 1.3), ('smear', (.37, .67), (.35, .42), .17, .46, 1.4), ('hole', .895, .635, .040, .52), ('smear', (.71, .80), (.65, .50), .17, .56, 1.4),
    ('burst', .515, .80, .16, .40, .07), ('hole', .275, .430, .046, .64), ('smear', (.29, .45), (.40, .29), .075, .60, 1.3), ('gouge', (.42, .70), (.27, .80), .009, .50), ('burst', .59, .71, .12, .66, .08),
    ('hole', .515, .840, .032, .70), ('burst', .09, .50, .14, .60, .08)]
MARKS = {
    'bunker': dict(seed=7, marks=WALLS),
    'elite': dict(seed=13, marks=WALLS),
    'depot': dict(seed=19, marks=[
        ('scrapes', 110, 5), ('gouge', (.20, .42), (.36, .51), .010, .12), ('hole', .425, .665, .036, .20), ('burst', .57, .35, .10, .30, .07), ('gouge', (.70, .31), (.83, .39), .009, .24), ('hole', .650, .300, .040, .34),
        ('smear', (.64, .33), (.56, .22), .08, .32, 1.3), ('burst', .22, .60, .15, .36, .07), ('smear', (.47, .56), (.31, .38), .11, .42, 1.2), ('hole', .275, .600, .046, .46), ('burst', .83, .50, .11, .46, .07),
        ('gouge', (.30, .66), (.345, .79), .009, .50), ('hole', .665, .605, .036, .56), ('burst', .47, .80, .10, .58, .07), ('hole', .355, .405, .036, .66), ('burst', .88, .62, .09, .70, .07)]),
    'sensor': dict(seed=29, marks=[
        ('scrapes', 90, 4), ('hole', .470, .130, .044, .14), ('gouge', (.57, .30), (.72, .43), .009, .22), ('burst', .345, .76, .13, .26, .06), ('hole', .690, .350, .036, .36), ('gouge', (.42, .62), (.36, .80), .009, .30),
        ('smear', (.47, .28), (.42, .05), .09, .42, 1.2), ('burst', .60, .80, .15, .44, .06), ('hole', .590, .835, .034, .50), ('burst', .71, .67, .09, .54, .07), ('smear', (.56, .78), (.50, .54), .10, .56, 1.2),
        ('hole', .455, .285, .030, .62), ('burst', .27, .83, .09, .70, .07), ('burst', .60, .19, .08, .74, .06)]),
    'shield': dict(seed=37, marks=[
        ('scrapes', 100, 5), ('hole', .560, .520, .046, .16), ('gouge', (.55, .39), (.69, .485), .009, .12), ('burst', .69, .60, .11, .28, .07), ('burst', .40, .70, .11, .32, .07), ('gouge', (.18, .50), (.27, .34), .009, .26),
        ('smear', (.56, .50), (.54, .32), .10, .38, 1.2), ('hole', .305, .485, .034, .44), ('burst', .855, .51, .10, .44, .07), ('hole', .625, .765, .036, .50), ('gouge', (.21, .64), (.32, .75), .009, .54),
        ('burst', .19, .42, .10, .56, .06), ('smear', (.31, .47), (.38, .34), .07, .52, 1.2), ('hole', .690, .575, .028, .64), ('burst', .57, .27, .07, .70, .07)]),
    'turret': dict(seed=47, marks=[
        ('scrapes', 110, 5), ('hole', .315, .400, .036, .16), ('gouge', (.52, .425), (.64, .355), .009, .12), ('burst', .43, .515, .11, .28, .07), ('gouge', (.75, .55), (.90, .665), .009, .26), ('burst', .61, .67, .14, .34, .06),
        ('smear', (.60, .44), (.50, .27), .10, .38, 1.2), ('hole', .610, .450, .036, .46), ('burst', .385, .74, .10, .40, .06), ('burst', .845, .425, .08, .54, .06), ('gouge', (.10, .555), (.24, .485), .009, .50),
        ('hole', .590, .680, .034, .56), ('burst', .915, .665, .09, .60, .07), ('smear', (.32, .40), (.38, .28), .07, .52, 1.2), ('hole', .475, .520, .028, .66), ('burst', .16, .53, .08, .74, .07)]),
}


def main():
    looks = beside('portrait')
    ap = argparse.ArgumentParser()
    ap.add_argument('names', nargs='*'); ap.add_argument('--shapes', default='/tmp/shapes')
    ap.add_argument('--res', type=int, default=384); ap.add_argument('--spp', type=int, default=48)
    ap.add_argument('--out', default=f'{looks.OUT}/scars')
    ap.add_argument('--look', default='', help='a folder for the clean and the battered picture themselves, to look at')
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    for name in a.names or list(MARKS):
        S = looks.SHOTS[name]
        s = preview.reset()
        s.view_settings.look, s.view_settings.exposure = portrait.LOOK, portrait.EXPOSURE
        looks.model(s, f'{a.shapes}/{name}.f32', S['size'])
        looks.floor(s, S['size'])
        portrait.lights(s, S['at'], S['size'], S['az'], S['el'], looks.STAND)
        preview.VIEWS['portrait'] = (S['az'], S['el'])
        preview.camera(s, 'portrait', Vector(S['at']), S['size'])
        s.render.film_transparent = True
        s.render.image_settings.color_mode = 'RGBA'
        s.cycles.samples = a.spp
        portrait.shape(s, a.res, 1)
        folder = tempfile.mkdtemp()

        def shoot(file):
            s.render.filepath = f'{folder}/{file}.png'
            bpy.ops.render.render(write_still=True)
            return np.asarray(looks.grounded(Image.open(s.render.filepath).convert('RGBA'))).astype(np.float32) / 255
        clean = shoot('clean')
        c = scars.Canvas(a.res, 1, MARKS[name]['seed'])
        c.grime()
        for kind, *what in MARKS[name]['marks']:
            getattr(c, kind)(*what)
        m = bpy.data.materials['building']
        split = next(n for n in m.node_tree.nodes if n.type == 'SEPARATE_COLOR')  # green: armor, everything but openings and lamps
        scars.wound([m], c, S['size'], steel=lambda _: split.outputs[1])
        hurt = shoot('hurt')
        scars.save(f'{a.out}/{name}.webp', c, clean, hurt)
        if a.look:
            os.makedirs(a.look, exist_ok=True)
            for n, x in (('clean', clean), ('hurt', hurt)):
                Image.fromarray((x * 255).round().astype(np.uint8)).save(f'{a.look}/{name}-{n}.png')
        print('DONE', name, flush=True)


if __name__ == '__main__':
    main()
