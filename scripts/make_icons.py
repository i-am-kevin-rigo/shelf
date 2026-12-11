"""Generate Shelf's app icons (book/poster spines on a shelf) from the same geometry as LOGO_SVG in js/core.js.

Usage (from the project root):  python scripts/make_icons.py
Writes favicon-32.png, apple-touch-icon.png, icon-192.png, icon-512.png and icon-maskable-512.png.
"""
import math
import os

from PIL import Image, ImageDraw

BG = '#0c0c10'
CARD = '#14141a'
SPINES = [(13, 17, 7, 30, '#e8b54d'), (22, 22, 6, 25, '#5dcaa5'), (30, 14, 8, 33, '#f5d287'), (40, 20, 6, 27, '#8c84e8')]
LEAN = (45.5, 21, 6, 26, '#f0997b', 14, (48.5, 47))  # x, y, w, h, colour, degrees clockwise, pivot
SHELF = (10, 47, 44, 4, '#9a762c')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def render(size, full_bleed, content=1.0):
    s = 1024
    im = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if full_bleed:
        d.rectangle([0, 0, s, s], fill=BG)
    else:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 15 / 64), fill=CARD)
    k = s / 64 * content
    off = (s - 64 * k) / 2

    def t(x, y):
        return off + x * k, off + y * k

    r = max(1, int(2 * k))
    for x, y, w, h, c in SPINES:
        d.rounded_rectangle([*t(x, y), *t(x + w, y + h)], radius=r, fill=c)
    x, y, w, h, c, deg, (px, py) = LEAN
    a = math.radians(deg)
    pts = []
    for cx, cy in [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]:
        dx, dy = cx - px, cy - py
        pts.append(t(px + dx * math.cos(a) - dy * math.sin(a), py + dx * math.sin(a) + dy * math.cos(a)))
    d.polygon(pts, fill=c)
    x, y, w, h, c = SHELF
    d.rounded_rectangle([*t(x, y), *t(x + w, y + h)], radius=r, fill=c)
    return im.resize((size, size), Image.LANCZOS)


def main():
    out = {
        'favicon-32.png': render(32, full_bleed=False),
        'apple-touch-icon.png': render(180, full_bleed=True),
        'icon-192.png': render(192, full_bleed=False),
        'icon-512.png': render(512, full_bleed=False),
        'icon-maskable-512.png': render(512, full_bleed=True, content=0.78),
    }
    for name, im in out.items():
        im.save(os.path.join(ROOT, name), optimize=True)
        print(name, os.path.getsize(os.path.join(ROOT, name)), 'bytes')


if __name__ == '__main__':
    main()
