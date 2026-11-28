# Burns a title bar ("Hybrid  |  <shot>") onto the top of each still, and cuts the HUD close-up.
# Usage: python3 label.py <dir>   (reads <shot>.png, writes labeled/<n>-<shot>.jpg)
import sys, os
from PIL import Image, ImageDraw, ImageFont

d = sys.argv[1]
SHOTS = [('overview', 'Overview'), ('battle', 'Battle close-up'), ('nuke', 'Nuke warning'),
         ('impact', 'Nuke impact'), ('stress', '800 units'), ('hud', 'HUD'), ('hud-console', 'HUD close-up: bottom console')]
font_path = '/usr/share/fonts/opentype/inter/Inter-Bold.otf'
out = os.path.join(d, 'labeled')
os.makedirs(out, exist_ok=True)

src = os.path.join(d, 'hud.png')
if os.path.exists(src):
    im = Image.open(src)
    w, h = im.size
    im.crop((0, int(h * 0.665), w, h)).save(os.path.join(d, 'hud-console.png'))

for i, (shot, title) in enumerate(SHOTS, 1):
    p = os.path.join(d, f'{shot}.png')
    if not os.path.exists(p):
        continue
    im = Image.open(p).convert('RGB')
    w, h = im.size
    bar = max(56, int(w * 0.035))
    canvas = Image.new('RGB', (w, h + bar), (14, 16, 20))
    canvas.paste(im, (0, bar))
    g = ImageDraw.Draw(canvas)
    f = ImageFont.truetype(font_path, int(bar * 0.5))
    text = f'Hybrid  |  {title}'
    tw = g.textlength(text, font=f)
    g.text(((w - tw) / 2, bar * 0.2), text, font=f, fill=(236, 240, 245))
    canvas.save(os.path.join(out, f'{i}-{shot}.jpg'), quality=90)
    print('labeled', shot)
