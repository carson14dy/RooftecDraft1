#!/usr/bin/env python3
"""Makes the app's brand files from Carson's logo (supplied 2026-11-06), kept as he sent it in
docs/design/logo/carson/:

  * rooftec-logo-full.png (with the mountains) and rooftec-logo.png (house only), cut from the paper so they sit
    on any ground, each with a -dark version whose ink is light;
  * the app icons (icon-192, icon-512, apple-touch-icon-180) and favicons (32, 64), made from the house mark
    (roof, chimney, amber gable) on the logo's paper colour. The smallest sizes thicken the strokes to stay legible.

Run from the repository root:  python3 scripts/brand-assets.py      (needs Python 3 with Pillow and numpy)
It writes to public/brand/. The output is committed; rerun it only when the originals change.
"""
import numpy as np
from PIL import Image, ImageFilter

SRC = 'docs/design/logo/carson/'
OUT = 'public/brand'
FULL = SRC + 'rooftec-logo-carson-full.png'
HOUSE = SRC + 'rooftec-logo-carson-house.png'
PAPER = np.array([253, 234, 210], float)
INK_LIGHT_FOR_DARK = np.array([244, 237, 227], float)  # ink colour on dark grounds
INK = np.array([56, 50, 40], float)            # measured from the logos
AMBER = np.array([205, 134, 38], float)

def to_rgba(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(float)
    a[:200, :260] = PAPER                      # the "07" sheet number is not part of the logo
    # Colour-to-alpha against the paper, darkening only: ink and amber are darker than the paper in every
    # channel, and a pixel lighter than the paper is paper texture.
    ac = np.clip((PAPER - a) / PAPER, 0, 1)
    raw = ac.max(axis=2)
    alpha = np.clip((raw - 0.07) / (0.70 - 0.07), 0, 1)
    safe = np.maximum(alpha, 1e-3)[..., None]
    rgb = np.clip((a - (1 - alpha[..., None]) * PAPER) / safe, 0, 255)
    # Faint edge pixels: their recovered colour is noise. Pin them to the ink, or to the amber where amber.
    amberish = (a[..., 0] - a[..., 2]) > 60
    faint = alpha < 0.6
    rgb[faint & ~amberish] = INK
    rgb[faint & amberish] = AMBER
    return rgb, alpha

def crop(rgb, alpha, pad):
    ys, xs = np.where(alpha > 0.2)
    y0, y1, x0, x1 = max(ys.min() - pad, 0), min(ys.max() + pad, alpha.shape[0]), max(xs.min() - pad, 0), min(xs.max() + pad, alpha.shape[1])
    return rgb[y0:y1, x0:x1], alpha[y0:y1, x0:x1]

def save(rgb, alpha, path, width=None, dark=False):
    rgb = rgb.copy()
    if dark:  # lighten the ink, keep the amber
        inkish = (rgb.max(axis=2) - rgb.min(axis=2)) < 60
        rgb[inkish] = INK_LIGHT_FOR_DARK
    im = Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), 'RGBA')
    if width:
        im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    im.save(path, optimize=True)
    return im.size

full_rgb, full_a = crop(*to_rgba(FULL), 12)
house_rgb, house_a = crop(*to_rgba(HOUSE), 12)
print('full lockup', save(full_rgb, full_a, f'{OUT}/rooftec-logo-full.png', 640))
print('full lockup dark', save(full_rgb, full_a, f'{OUT}/rooftec-logo-full-dark.png', 640, dark=True))
print('house lockup', save(house_rgb, house_a, f'{OUT}/rooftec-logo.png', 480))
print('house lockup dark', save(house_rgb, house_a, f'{OUT}/rooftec-logo-dark.png', 480, dark=True))

# The house mark alone (roof, chimney, amber gable): rows/columns of the second logo above the lettering.
rgb, a = to_rgba(HOUSE)
a = a.copy()
yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
roof_right = 325 + (xx - 722) * (162 / 343)      # the right slope, peak (722, 325) to eave (1065, 487)
a[(xx > 940) & (yy > roof_right + 22)] = 0          # the swash under the right eave
a[(xx > 840) & (xx <= 940) & (yy > 470)] = 0        # the swash below the amber gable
a[(yy > 450) & (xx > 480) & (xx < 525)] = 0         # the short wall stroke that joins the R
def drop_specks(alpha, keep_area=400):
    """Removes detached bits smaller than keep_area pixels (stray brush flecks), keeping the drawn strokes."""
    on = alpha > 0.15
    seen = np.zeros(on.shape, bool)
    out = alpha.copy()
    h, w = on.shape
    for y0, x0 in zip(*np.nonzero(on)):
        if seen[y0, x0]:
            continue
        stack, comp = [(y0, x0)], []
        seen[y0, x0] = True
        while stack:
            y, x = stack.pop()
            comp.append((y, x))
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and on[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True
                    stack.append((ny, nx))
        if len(comp) < keep_area:
            ys, xs = zip(*comp)
            out[list(ys), list(xs)] = 0
    return out

mark_rgb, mark_a = crop(rgb[300:530, 310:1090], drop_specks(a[300:530, 310:1090]), 6)

def icon(size, background, thicken, path, mark_share=0.8):
    m_a = mark_a
    if thicken:
        m_a = np.asarray(Image.fromarray((mark_a * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(thicken))).astype(float) / 255
    mark = Image.fromarray(np.dstack([mark_rgb, m_a * 255]).astype(np.uint8), 'RGBA')
    w = round(size * mark_share)
    mark = mark.resize((w, round(mark.height * w / mark.width)), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), background)
    canvas.alpha_composite(mark, ((size - mark.width) // 2, (size - mark.height) // 2 + round(size * 0.04)))
    canvas.save(path, optimize=True)

PAPER_BG = (253, 234, 210, 255)
icon(512, PAPER_BG, 0, f'{OUT}/icon-512.png', 0.80)          # maskable: the eaves reach the safe zone's edge
icon(192, PAPER_BG, 5, f'{OUT}/icon-192.png', 0.80)
icon(180, PAPER_BG, 5, f'{OUT}/apple-touch-icon-180.png', 0.88)
icon(64, PAPER_BG, 13, f'{OUT}/favicon-64.png', 0.92)        # browser tabs: on paper, so it shows on dark tabs too
icon(32, PAPER_BG, 19, f'{OUT}/favicon-32.png', 0.94)
print('icons done')
