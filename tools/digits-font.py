"""Makes the digits of the HUD font equally wide on request, so a number stands still while it counts.

    pip install fonttools brotli
    python tools/digits-font.py          (after npm install; writes src/fonts/digits-<weight>.woff2)

Rajdhani has no tabular figures, so `font-variant-numeric: tabular-nums` does nothing with it. The three small fonts this
writes hold its ten digits and nothing else. As they are they look the same as before, and with tabular-nums each digit
stands in the middle of a slot of the same width. src/style.css puts them in front of the font they came from.
The font is under the SIL Open Font License, and so are these: see src/fonts/OFL.txt.
"""
import os
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SOURCE = os.path.join(ROOT, 'node_modules/@fontsource/rajdhani/files/rajdhani-latin-{}-normal.woff2')
TARGET = os.path.join(ROOT, 'src/fonts/digits-{}.woff2')
NAME = 'Centerfall Digits'

for weight in (500, 600, 700):
    font = TTFont(SOURCE.format(weight))
    options = Options(layout_features=['kern'], name_IDs=['*'], notdef_outline=True)
    subset = Subsetter(options)
    subset.populate(text='0123456789')
    subset.subset(font)
    digits = [font.getBestCmap()[ord(c)] for c in '0123456789']
    glyphs, metrics = font.getGlyphSet(), font['hmtx']
    # the slot is as wide as a zero, the widest digits lose a hair of space at their sides
    slot = metrics[digits[0]][0]
    new = {}
    for name in digits:
        shift = round((slot - metrics[name][0]) / 2)
        outline, pen = DecomposingRecordingPen(glyphs), TTGlyphPen(None)
        glyphs[name].draw(outline)
        outline.replay(TransformPen(pen, (1, 0, 0, 1, shift, 0)))
        new[name + '.tab'] = (pen.glyph(), (slot, metrics[name][1] + shift))
    font.setGlyphOrder(font.getGlyphOrder() + list(new))
    for name, (glyph, metric) in new.items():
        font['glyf'].glyphs[name] = glyph
        metrics[name] = metric
    font['glyf'].glyphOrder = font.getGlyphOrder()
    font['maxp'].numGlyphs = len(font.getGlyphOrder())
    addOpenTypeFeaturesFromString(font, 'feature tnum {%s} tnum;' % ' '.join(f'sub {n} by {n}.tab;' for n in digits), tables=['GSUB'])
    for record in list(font['name'].names):
        if record.nameID in (1, 3, 4, 6, 16):
            font['name'].setName(NAME.replace(' ', '') + f'-{weight}' if record.nameID == 6 else NAME, record.nameID, record.platformID, record.platEncID, record.langID)
    font.flavor = 'woff2'
    os.makedirs(os.path.dirname(TARGET), exist_ok=True)
    font.save(TARGET.format(weight))
    print(TARGET.format(weight), os.path.getsize(TARGET.format(weight)), 'bytes, slot', slot)
