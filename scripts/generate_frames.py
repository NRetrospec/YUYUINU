"""
generate_frames.py — generates the animation frames MISSING from the
provided sheets (run cycles, jump/fall, dash, hurt, charge aura) with the
OpenAI image API (gpt-image-1, edits endpoint with reference frames for
style/character fidelity).

Usage:
  python scripts/generate_frames.py            # generate raw strips
  python scripts/generate_frames.py --retry X  # regenerate one job by name

Raw strips land in scripts/out/gen/. Run integrate_frames.py afterwards to
slice + normalize + register them in frames.json.
"""

import base64
import os
import sys

import requests

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FRAMES_DIR = os.path.join(ROOT, "public", "sprites", "frames")
GEN_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out", "gen")

API_URL = "https://api.openai.com/v1/images/edits"


def load_key():
    env_path = os.path.join(ROOT, ".env")
    with open(env_path) as f:
        for line in f:
            line = line.strip()
            if line.startswith("OPENAI_API_KEY"):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("OPENAI_API_KEY not found in .env")


STYLE = (
    "Retro 90s anime cel-style pixel art game sprite, thick dark outlines, "
    "limited palette, crisp pixels, NO anti-aliasing halos, "
    "fully transparent background, side-scroller perspective. "
    "Match the EXACT art style, proportions, colors and pixel density of the "
    "reference sprite images."
)

YUSUKE_DESC = (
    "Yusuke: teenage fighter with slicked-back black hair, brown eyes, "
    "wearing a plain green high-collar school jumpsuit (jacket + pants) "
    "and dark shoes, exactly as in the reference images."
)

INU_DESC = (
    "Inuyasha: silver-white long haired half-demon with dog ears on top of "
    "his head, amber eyes, wearing a baggy red kimono (suikan) with white "
    "sleeve ties, barefoot, exactly as in the reference images."
)

JOBS = [
    {
        "name": "yusuke_runstrip",
        "refs": ["yusuke_gun_0", "yusuke_punch_0", "yusuke_kick_5"],
        "size": "1536x1024",
        "prompt": (
            f"{STYLE} {YUSUKE_DESC} "
            "Create a sprite sheet: EXACTLY 6 evenly-spaced frames in ONE "
            "horizontal row, of this character in a fast RUN CYCLE side view "
            "facing RIGHT (contact, recoil, push-off, airborne, opposite "
            "contact, opposite push-off). Same character height in every "
            "frame, feet on a common invisible baseline, frames clearly "
            "separated by transparent gaps."
        ),
    },
    {
        "name": "inu_runstrip",
        "refs": ["inu_idle_0", "inu_fin_1", "inu_fin_2"],
        "size": "1536x1024",
        "prompt": (
            f"{STYLE} {INU_DESC} "
            "Create a sprite sheet: EXACTLY 5 SMALL evenly-spaced frames in ONE "
            "horizontal row, of this character in a fast RUN CYCLE side view "
            "facing RIGHT, hair trailing. CRITICAL: every sprite must be "
            "FULLY INSIDE the canvas with wide transparent margins around "
            "it - none may touch the image edges or another sprite. Each "
            "sprite at most 1/6 of the canvas width. Same character height "
            "every frame, feet on a common baseline."
        ),
    },
    {
        "name": "inu_airstrip",
        "refs": ["inu_idle_0", "inu_fin_2", "inu_fin_3"],
        "size": "1536x1024",
        "prompt": (
            f"{STYLE} {INU_DESC} "
            "Create a sprite sheet: EXACTLY 4 SMALL evenly-spaced frames in ONE "
            "horizontal row, side view facing RIGHT: "
            "1) jumping up, knees tucked, hair swept down. "
            "2) mid-air rising, body extended. "
            "3) falling, arms up, hair swept up, robe billowing. "
            "4) hurt recoil pose, knocked back, grimacing. "
            "CRITICAL: every sprite must be FULLY INSIDE the canvas with "
            "wide transparent margins - none may touch the image edges or "
            "another sprite. Each sprite at most 1/5 of the canvas width."
        ),
    },
    {
        "name": "dashstrip",
        "refs": ["yusuke_kick_1", "inu_fin_1"],
        "size": "1536x1024",
        "prompt": (
            f"{STYLE} "
            "Create a sprite sheet: EXACTLY 2 evenly-spaced frames in ONE "
            "horizontal row, side view facing RIGHT: "
            f"1) {YUSUKE_DESC} in a horizontal forward DASH lunge pose, body "
            "leaning hard forward, motion-ready. "
            f"2) {INU_DESC} in a horizontal forward DASH lunge pose, body low "
            "and leaning hard forward, hair trailing behind. "
            "Frames clearly separated by transparent gaps."
        ),
    },
    {
        "name": "yusuke_charge",
        "refs": ["yusuke_gun_2", "yusuke_gun_0"],
        "size": "1024x1024",
        "prompt": (
            f"{STYLE} {YUSUKE_DESC} "
            "ONE single sprite: the character standing in a power-up CHARGING "
            "pose, fists clenched at his sides, knees slightly bent, head "
            "tilted up slightly with intense expression, surrounded by a "
            "swirling translucent BLUE spirit-energy aura with small rising "
            "energy wisps. His face and body must remain fully visible and "
            "opaque under the aura. Side view facing RIGHT."
        ),
    },
]


def main():
    key = load_key()
    os.makedirs(GEN_DIR, exist_ok=True)
    only = None
    if len(sys.argv) > 2 and sys.argv[1] == "--retry":
        only = sys.argv[2]

    for job in JOBS:
        if only and job["name"] != only:
            continue
        out_path = os.path.join(GEN_DIR, f"{job['name']}.png")
        if os.path.exists(out_path) and not only:
            print(f"skip (exists): {job['name']}")
            continue
        print(f"generating {job['name']} ...")
        files = []
        for i, ref in enumerate(job["refs"]):
            p = os.path.join(FRAMES_DIR, f"{ref}.png")
            files.append(("image[]", (f"{ref}.png", open(p, "rb"), "image/png")))
        data = {
            "model": "gpt-image-1",
            "prompt": job["prompt"],
            "size": job["size"],
            "quality": "high",
            "background": "transparent",
            "input_fidelity": "high",
            "n": "1",
        }
        r = requests.post(
            API_URL,
            headers={"Authorization": f"Bearer {key}"},
            data=data,
            files=files,
            timeout=600,
        )
        if r.status_code != 200:
            print(f"  ERROR {r.status_code}: {r.text[:500]}")
            continue
        b64 = r.json()["data"][0]["b64_json"]
        with open(out_path, "wb") as f:
            f.write(base64.b64decode(b64))
        print(f"  -> {out_path}")


if __name__ == "__main__":
    main()
