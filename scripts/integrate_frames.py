"""
integrate_frames.py — slices the OpenAI-generated strips (scripts/out/gen/),
normalizes them to the native pixel scale of the hand-made sprites, and
registers them in public/sprites/frames/frames.json.

Generated sprites often touch, so slicing cuts at MINIMUM-OCCUPANCY columns
near the expected even grid positions (clips at most a few trailing-foot
pixels). Frames touching the strip edge are dropped. One common scale per
strip (NEAREST) keeps the run-cycle bob and crisp pixels.
"""

import json
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FRAMES_DIR = os.path.join(ROOT, "public", "sprites", "frames")
GEN_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "gen")
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")

# expected: how many sprites the strip was asked for
STRIPS = {
    "yusuke_runstrip.png": { "expected": 6, "prefix": "yusuke_run", "targetH": 168 },
    "inu_runstrip.png":    { "expected": 5, "prefix": "inu_run", "targetH": 112 },
    "inu_airstrip.png":    { "expected": 4, "names": ["inu_jump2_0", "inu_fall2_0", "inu_hurt2_0", "inu_air_x"], "targetH": 116 },
    "dashstrip.png":       { "expected": 2, "names": ["yusuke_dash_0", "inu_dash_0"], "perFrameH": [150, 108] },
    "yusuke_charge.png":   { "expected": 1, "names": ["yusuke_charge_0"], "targetH": 196 },
}

ALPHA_ON = 24


def occupancy(im):
    w, h = im.size
    a = im.getchannel("A").load()
    occ = [0] * w
    for x in range(w):
        c = 0
        for y in range(0, h, 2):
            if a[x, y] > ALPHA_ON:
                c += 1
        occ[x] = c
    return occ


def slice_minima(im, n):
    """Cut into n cells at the least-occupied column near each grid line."""
    w, h = im.size
    occ = occupancy(im)
    cuts = [0]
    for k in range(1, n):
        cx = round(w * k / n)
        win = round(w / n * 0.3)
        x0, x1 = max(1, cx - win), min(w - 1, cx + win)
        best = min(range(x0, x1), key=lambda x: occ[x])
        cuts.append(best)
    cuts.append(w)
    cells = []
    for i in range(n):
        c = im.crop((cuts[i], 0, cuts[i + 1], h))
        bbox = c.getbbox()
        if not bbox:
            cells.append(None)
            continue
        trimmed = c.crop(bbox)
        # drop frames that are clipped by the strip edge (incomplete art)
        touchesEdge = (cuts[i] == 0 and bbox[0] <= 1) or (cuts[i + 1] == w and bbox[2] >= (cuts[i + 1] - cuts[i]) - 1)
        clippedByCut = occ[max(0, cuts[i])] > h * 0.12 or (cuts[i + 1] < w and occ[cuts[i + 1] - 1] > h * 0.12)
        tooSmall = trimmed.size[0] < 40 or trimmed.size[1] < 80
        cells.append(None if (touchesEdge and clippedByCut) or tooSmall else trimmed)
    return cells


def main():
    meta = json.load(open(os.path.join(FRAMES_DIR, "frames.json")))
    # clear earlier generated entries
    for k in [k for k, v in meta.items() if isinstance(v, dict) and v.get("generated")]:
        p = os.path.join(FRAMES_DIR, f"{k}.png")
        if os.path.exists(p):
            os.remove(p)
        del meta[k]

    added = []
    for fname, cfg in STRIPS.items():
        path = os.path.join(GEN_DIR, fname)
        if not os.path.exists(path):
            print(f"missing: {fname}")
            continue
        im = Image.open(path).convert("RGBA")
        cells = slice_minima(im, cfg["expected"])
        kept = [c for c in cells if c is not None]
        print(f"{fname}: kept {len(kept)}/{cfg['expected']}")

        if "perFrameH" in cfg:
            scales = [cfg["perFrameH"][min(i, len(cfg["perFrameH"]) - 1)] / f.size[1]
                      for i, f in enumerate(kept)]
        else:
            tallest = max(f.size[1] for f in kept)
            scales = [cfg["targetH"] / tallest] * len(kept)

        for i, frame in enumerate(kept):
            if "names" in cfg:
                if i >= len(cfg["names"]):
                    break
                name = cfg["names"][i]
                if name.endswith("_x"):
                    continue  # overflow slot
            else:
                name = f"{cfg['prefix']}_{i}"
            s = scales[i]
            nw = max(1, round(frame.size[0] * s))
            nh = max(1, round(frame.size[1] * s))
            small = frame.resize((nw, nh), Image.NEAREST)
            small.save(os.path.join(FRAMES_DIR, f"{name}.png"))
            meta[name] = { "w": nw, "h": nh, "ax": nw // 2, "ay": nh, "generated": True }
            added.append(name)
            print(f"  {name}: {nw}x{nh}")

    json.dump(meta, open(os.path.join(FRAMES_DIR, "frames.json"), "w"), indent=1)
    print(f"frames.json: +{len(added)} generated frames")

    if added:
        cells = []
        for n in added:
            f = Image.open(os.path.join(FRAMES_DIR, f"{n}.png"))
            bg = Image.new("RGBA", f.size, (255, 0, 255, 255))
            bg.alpha_composite(f)
            cells.append(bg)
        cw = max(c.size[0] for c in cells) + 6
        ch = max(c.size[1] for c in cells) + 6
        cols = 8
        rows = (len(cells) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * cw, rows * ch), (40, 40, 60))
        for i, c in enumerate(cells):
            sheet.paste(c, ((i % cols) * cw + 3, (i // cols) * ch + 3))
        sheet.save(os.path.join(OUT_DIR, "contact_generated.png"))
        print("contact_generated.png written")


if __name__ == "__main__":
    main()
