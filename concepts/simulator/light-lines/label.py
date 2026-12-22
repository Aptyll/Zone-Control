# Builds the four labeled stills. Usage: python3 label.py <captureDir> <outDir>
import os
import sys
from PIL import Image, ImageDraw, ImageFont

src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
FONT = '/usr/share/fonts/opentype/inter/Inter-%s.otf'
font = lambda size, w='SemiBold': ImageFont.truetype(FONT % w, size)


def load(name):
    im = Image.open(f'{src}/{name}.png').convert('RGB')
    return im.resize((im.width // 2, im.height // 2), Image.LANCZOS)


def tag(im, text):
    g = ImageDraw.Draw(im, 'RGBA')
    f = font(24)
    w = g.textlength(text, font=f)
    x, y = im.width - w - 60, im.height - 66
    g.rounded_rectangle((x - 18, y - 8, x + w + 18, y + 38), 6, fill=(8, 10, 13, 225))
    g.text((x, y), text, font=f, fill=(226, 231, 238))


def save(im, n, title):
    tag(im, f'Light Lines  |  {title}')
    im.save(f'{out}/{n}.jpg', quality=94, subsampling=0)


save(load('board'), '1-full-board', 'Full board')

im = load('tiles')
# the middle row is the subject; its neighbours above and below step back
dark = Image.new('RGB', im.size, (5, 6, 9))
for box in ((0, 0, 1920, 330), (0, 750, 1920, 1080)):
    im.paste(Image.blend(im.crop(box), dark.crop(box), 0.62), box[:2])
g = ImageDraw.Draw(im)
for i, (ring, unit) in enumerate((('Outer ring', 'Trooper'), ('Second ring', 'Raider'), ('Third ring', 'Brute'), ('Center', 'Sniper'))):
    g.text((240 + i * 480, 792), ring, font=font(30), fill=(226, 231, 238), anchor='mm')
    g.text((240 + i * 480, 830), f'makes {unit}s', font=font(22, 'Medium'), fill=(158, 167, 178), anchor='mm')
save(im, '2-tile-close-ups', 'Tile close-ups')

im = load('bunker')
g = ImageDraw.Draw(im)
for i, name in enumerate(('Raider', 'Brute', 'Sniper')):
    t = load(f'roster{i + 1}')
    x, y = 40, 36 + i * 341
    im.paste(t, (x, y))
    g.rectangle((x - 1, y - 1, x + 420, y + 315), outline=(74, 82, 92), width=2)
    g.text((x + 14, y + 282), f'{name} bunker', font=font(20), fill=(226, 231, 238))
save(im, '3-bunker', 'Bunker, Troopers walking out')

save(load('battle'), '4-battle', 'Battle')
