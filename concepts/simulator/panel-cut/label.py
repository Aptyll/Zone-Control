"""Shrinks the double-size renders to 1920x1080 and labels them. Usage: python label.py <renderDir> <outDir>"""
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
FONT = subprocess.run(['fc-match', '-f', '%{file}', 'sans:bold'], capture_output=True, text=True).stdout
SHOTS = {
    '1-full-board': 'Full board', '2-tile-close-ups': 'Tile close-ups', '3-bunker': 'Bunker releasing units', '4-battle': 'Battle',
}
# captions on one tile of each ring: x center, name
TILES = [(255, 'Makes Troopers'), (725, 'Makes Raiders'), (1195, 'Makes Brutes'), (1665, 'Makes Snipers')]


def tag(d, x, y, text, size, center=False):
    f = ImageFont.truetype(FONT, size)
    w = d.textlength(text, font=f)
    if center:
        x -= w / 2
    d.rectangle((x - 12, y - 7, x + w + 12, y + size * 1.2 + 7), fill=(6, 9, 12, 205))
    d.text((x, y), text, font=f, fill=(226, 231, 235, 255))


for name, title in SHOTS.items():
    im = Image.open(f'{src}/{name}.png').convert('RGB').resize((1920, 1080), Image.LANCZOS)
    d = ImageDraw.Draw(im, 'RGBA')
    tag(d, 28, 24, f'Concept 1, Panel Cut: {title}', 24)
    if name.startswith('2'):
        for x, t in TILES:
            tag(d, x, 354, t, 22, center=True)
    im.save(f'{out}/{name}.jpg', quality=94)
