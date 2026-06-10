"""
slice_sprites.py — Sprite extraction pipeline for Spirit Crossover.

Slices the two 1280x714 reference-sheet JPGs into transparent per-frame PNGs
using hand-verified cell boxes (the sheets are tables with dark border
lines; geometry was measured from line detection + visual inspection).

Per cell:
  flood-fill the grid-paper background from the cell edges -> transparent.
  Thick cel outlines stop the fill so sprite interiors survive.
  Small stray components (frame numbers, border fragments) are removed.

NO resampling, NO recoloring — pixels are kept verbatim or made transparent.

Output:
  public/sprites/frames/<group>_<i>.png     transparent, native resolution
  public/sprites/frames/frames.json         per-frame geometry (w, h, anchor)
  scripts/out/contact_<sheet>.png           visual verification sheet
"""

import json
import os
import sys
from collections import deque

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SPRITES_DIR = os.path.join(ROOT, "public", "sprites")
FRAMES_DIR = os.path.join(SPRITES_DIR, "frames")
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")

BG_MIN_LUMA = 110
BG_MAX_SAT = 48
MIN_COMPONENT = 90  # px; drops frame numbers / border-line fragments

# (group_name, y0, y1, [x split points]) — N splits -> N-1 frames
YUSUKE = "photo_4934024190625516640_y.jpg"
INUYASHA = "photo_4934024190625516643_y.jpg"

SHEETS = {
    YUSUKE: [
        # Row 1 — SPIRIT GUN: idle, form gun, gathering, charging,
        #          fired-small, fired-med, fired-large, recoil
        ("yusuke_gun", 43, 230, [160 * i for i in range(9)]),
        # Row 2 — PUNCH COMBO: ready, jab prep, jab, cross prep, cross,
        #          uppercut prep, uppercut, follow through
        ("yusuke_punch", 275, 459, [160 * i for i in range(9)]),
        # Row 3 — SPIRIT WAVE KICK: jump, midair, kick, impact, reset,
        #          descent, landing, idle
        ("yusuke_kick", 517, 690, [160 * i for i in range(9)]),
    ],
    INUYASHA: [
        ("inu_idle", 74, 198, [22, 149, 277, 405, 533]),
        ("inu_unsheath", 74, 198, [641, 789, 938, 1088, 1258]),
        # Wind Scar Vertical: stance, windup, raise, overhead+fx,
        #   slash-down, giant fx, follow-through
        ("inu_wsv", 201, 358, [22, 149, 277, 405, 638, 790, 981, 1130]),
        # Wind Scar Horizontal: stance, windup, arc-start, crescent fx,
        #   big slash, crouch low, pull back
        ("inu_wsh", 383, 517, [22, 149, 277, 432, 638, 1043, 1163, 1280]),
        # Finishing Blow / Jump Attack: stance, crouch, leap, air slash,
        #   landing slam
        ("inu_fin", 554, 691, [22, 149, 298, 448, 618, 767]),
        ("inu_after", 554, 691, [810, 938], [959, 1087], [1108, 1236]),
    ],
}


# Background reference colors measured from the sheets: grid paper + grid
# lines. NOTE: Inuyasha's silver hair is the SAME color family as the paper,
# so color alone cannot separate sprite from background — the flood fill
# additionally refuses to cross EDGE BARRIERS (the art's dark cel outlines,
# detected by luma gradient), which keeps it out of the hair/face even where
# JPG compression has nicked the outline.
BG_REFS = [(195, 207, 218), (205, 216, 222), (165, 182, 194), (147, 160, 172)]
BG_DIST = 30          # max per-sample Euclidean distance to count as bg
EDGE_BARRIER = 36     # luma step that blocks the flood: above grid-line
                      # contrast (~27) but below cel-outline contrast (100+)


# Per-sheet pipeline: Yusuke's sheet has a checkered light bg and a dark,
# high-contrast sprite — the loose luma/saturation classifier with no edge
# barriers extracts it perfectly. Inuyasha's silver hair shares the exact
# color of the grid paper, so his sheet needs tight color refs + barriers.
def is_bg_loose(px):
    r, g, b = px[0], px[1], px[2]
    luma = (r * 299 + g * 587 + b * 114) // 1000
    sat = max(r, g, b) - min(r, g, b)
    return luma >= BG_MIN_LUMA and sat <= BG_MAX_SAT


def is_bg_tight(px):
    r, g, b = px[0], px[1], px[2]
    for (br, bgc, bb) in BG_REFS:
        if (r - br) ** 2 + (g - bgc) ** 2 + (b - bb) ** 2 <= BG_DIST ** 2:
            return True
    return False


def flood_alpha(im, is_bg, use_barriers):
    """RGBA copy with background flood-filled transparent from the borders.
    The fill only crosses low-gradient bg-colored pixels; tiny stray
    components (frame numbers, border fragments) are then removed."""
    w, h = im.size
    src = im.load()

    # luma + edge barrier map. Barriers only apply to the DARKER bg shades:
    # those colors double as outline/hair JPG-blend colors at the leak points,
    # while bright paper must stay barrier-free or FX soft edges trap paper
    # rectangles behind them.
    def is_dark_bg(px):
        r, g, b = px[0], px[1], px[2]
        for (br, bgc, bb) in ((165, 182, 194), (147, 160, 172)):
            if (r - br) ** 2 + (g - bgc) ** 2 + (b - bb) ** 2 <= 34 ** 2:
                return True
        return False

    barrier = [[False] * w for _ in range(h)]
    if use_barriers:
        luma = [[(src[x, y][0] * 299 + src[x, y][1] * 587 + src[x, y][2] * 114) // 1000
                 for x in range(w)] for y in range(h)]
        for y in range(h):
            for x in range(w):
                if not is_dark_bg(src[x, y]):
                    continue
                l0 = luma[y][x]
                if ((x > 0 and abs(l0 - luma[y][x - 1]) > EDGE_BARRIER) or
                        (x < w - 1 and abs(l0 - luma[y][x + 1]) > EDGE_BARRIER) or
                        (y > 0 and abs(l0 - luma[y - 1][x]) > EDGE_BARRIER) or
                        (y < h - 1 and abs(l0 - luma[y + 1][x]) > EDGE_BARRIER)):
                    barrier[y][x] = True

    keep = [[True] * w for _ in range(h)]
    q = deque()

    def seed(x, y):
        # cell edges are outside the art — seed regardless of barrier
        if keep[y][x] and is_bg(src[x, y]):
            keep[y][x] = False
            q.append((x, y))

    for x in range(w):
        seed(x, 0)
        seed(x, h - 1)
    for y in range(h):
        seed(0, y)
        seed(w - 1, y)
    while q:
        x, y = q.popleft()
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if (0 <= nx < w and 0 <= ny < h and keep[ny][nx] and
                    is_bg(src[nx, ny]) and not barrier[ny][nx]):
                keep[ny][nx] = False
                q.append((nx, ny))

    # defringe: one pass — bg-colored pixels touching transparency go too
    # (removes the 1px halo the barrier protects without re-opening leaks)
    fringe = []
    for y in range(h):
        for x in range(w):
            if not keep[y][x]:
                continue
            if not is_bg(src[x, y]):
                continue
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and not keep[ny][nx]:
                    fringe.append((x, y))
                    break
    for (x, y) in fringe:
        keep[y][x] = False

    seen = [[False] * w for _ in range(h)]
    for y0 in range(h):
        for x0 in range(w):
            if keep[y0][x0] and not seen[y0][x0]:
                comp = []
                q2 = deque([(x0, y0)])
                seen[y0][x0] = True
                while q2:
                    cx, cy = q2.popleft()
                    comp.append((cx, cy))
                    for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
                        if 0 <= nx < w and 0 <= ny < h and keep[ny][nx] and not seen[ny][nx]:
                            seen[ny][nx] = True
                            q2.append((nx, ny))
                # drop: tiny stray components (numbers, border fragments),
                # enclosed paper pockets (mostly bg-colored — real art pockets
                # like sword whites are not bg-classified), and label text
                # (small components confined to the top label strip of a cell)
                bgCount = sum(1 for cx, cy in comp if is_bg(src[cx, cy]))
                topMost = max(cy for cx, cy in comp)
                isLabelText = topMost < 26 and len(comp) < 500
                if (len(comp) < MIN_COMPONENT or bgCount / len(comp) >= 0.8 or
                        isLabelText):
                    for cx, cy in comp:
                        keep[cy][cx] = False

    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dst = out.load()
    for y in range(h):
        for x in range(w):
            if keep[y][x]:
                p = src[x, y]
                dst[x, y] = (p[0], p[1], p[2], 255)
    return out


def cells_for(spec):
    """Yield (x0, x1) cell ranges from a spec entry (splits or explicit boxes)."""
    name, y0, y1 = spec[0], spec[1], spec[2]
    rest = spec[3:]
    if len(rest) == 1 and isinstance(rest[0], list) and not isinstance(rest[0][0], list):
        splits = rest[0]
        for i in range(len(splits) - 1):
            yield (splits[i] + 2, splits[i + 1] - 1)
    else:
        for box in rest:
            yield (box[0] + 2, box[1] - 1)


def main():
    os.makedirs(FRAMES_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    meta = {}
    for sheet, groups in SHEETS.items():
        sheet_isbg = is_bg_loose if sheet == YUSUKE else is_bg_tight
        sheet_barriers = sheet != YUSUKE
        im = Image.open(os.path.join(SPRITES_DIR, sheet)).convert("RGB")
        frames = []
        for spec in groups:
            name, y0, y1 = spec[0], spec[1], spec[2]
            for i, (x0, x1) in enumerate(cells_for(spec)):
                cell = im.crop((x0, y0, x1, y1))
                rgba = flood_alpha(cell, sheet_isbg, sheet_barriers)
                bbox = rgba.getbbox()
                if bbox is None:
                    print(f"  !! {name}_{i}: empty after fill")
                    continue
                cropped = rgba.crop(bbox)
                fname = f"{name}_{i}.png"
                cropped.save(os.path.join(FRAMES_DIR, fname))
                cw, ch = x1 - x0, y1 - y0
                # anchor: cell bottom-center, in cropped-image coordinates
                meta[f"{name}_{i}"] = {
                    "w": cropped.size[0], "h": cropped.size[1],
                    "ax": round(cw / 2 - bbox[0]),
                    "ay": ch - bbox[1],
                }
                frames.append((fname, cropped))
                print(f"  {fname}: {cropped.size[0]}x{cropped.size[1]} "
                      f"anchor=({meta[f'{name}_{i}']['ax']},{meta[f'{name}_{i}']['ay']})")
        # contact sheet
        cols = 8
        cw = max(f.size[0] for _, f in frames) + 8
        ch = max(f.size[1] for _, f in frames) + 8
        rows = (len(frames) + cols - 1) // cols
        contact = Image.new("RGBA", (cols * cw, rows * ch), (40, 40, 60, 255))
        for i, (_, f) in enumerate(frames):
            contact.paste(f, ((i % cols) * cw + 4, (i // cols) * ch + 4), f)
        cname = "yusuke" if sheet == YUSUKE else "inuyasha"
        contact.save(os.path.join(OUT_DIR, f"contact_{cname}.png"))
        print(f"[{cname}] {len(frames)} frames -> contact_{cname}.png")

    with open(os.path.join(FRAMES_DIR, "frames.json"), "w") as fp:
        json.dump(meta, fp, indent=1)
    print(f"frames.json written ({len(meta)} frames)")


if __name__ == "__main__":
    sys.exit(main())
