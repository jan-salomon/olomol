#!/usr/bin/env python3
"""The manuals' screenshots as PNGs of 256 colours: about a third of their size, the same to the eye (a
screenshot's colours are flat: the app's, its text anti-aliased), so the PDFs are a third as large too.
scripts/manual-shots.mjs runs it on the pictures it takes; by hand:

    python3 scripts/shrink-pictures.py docs/img docs/en/img

Needs Pillow with libimagequant (pngquant's library; Fedora's python3-pillow has it): without it the pictures
are left in full colour. A picture already in 256 colours, or one that wouldn't get smaller, is left as it is.

(Not Pillow's median cut: it merges a colour that covers little of the picture into a larger one, so the dock's
S, P and F came out red, red and grey, and a 3D model's shading fell into bands, a ringed dot for the shine on a
nitrogen. libimagequant keeps small patches of colour and smooth shading.)"""
import os
import sys

from PIL import Image, features

QUANTIZER = features.check('libimagequant')


def shrink(path):
    image = Image.open(path)
    if image.mode == 'P' or not QUANTIZER:
        return None
    before = os.path.getsize(path)
    # (see-through parts kept as they are)
    small = image.convert('RGBA' if 'A' in image.getbands() else 'RGB').quantize(256, method=Image.Quantize.LIBIMAGEQUANT)
    out = path + '.small'
    small.save(out, format='PNG', optimize=True)
    after = os.path.getsize(out)
    if after >= before:
        os.remove(out)
        return None
    os.replace(out, path)
    return before, after


def main(folders):
    total = [0, 0]
    for folder in folders:
        for name in sorted(os.listdir(folder)):
            if not name.endswith('.png'):
                continue
            done = shrink(os.path.join(folder, name))
            if done:
                total[0] += done[0]
                total[1] += done[1]
    if not QUANTIZER:
        print('pictures not shrunk: this Pillow has no libimagequant (they stay in full colour)')
    if total[0]:
        print(f'pictures: {total[0] / 1e6:.1f} MB → {total[1] / 1e6:.1f} MB')


if __name__ == '__main__':
    main(sys.argv[1:] or ['docs/img', 'docs/en/img'])
