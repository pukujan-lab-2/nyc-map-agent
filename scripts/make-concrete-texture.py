"""Draws the street-level sidewalk texture (public/textures/concrete.png): speckled light grey flags with
dark joints, seeded so it is stable. Authored here (no third-party art), released with the repo under CC0.

The facade patterns this script also drew went with the textured 3D city, which the cartoon city
replaced (#341).

    python3 scripts/make-concrete-texture.py
"""
import random
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path("public/textures")
OUT.mkdir(parents=True, exist_ok=True)

rng = random.Random(7)
C = 64
im = Image.new("RGBA", (C, C), "#c9c4ba")
px = im.load()
for x in range(C):
    for y in range(C):
        v = rng.randint(-10, 10)
        px[x, y] = (201 + v, 196 + v, 186 + v, 255)
d = ImageDraw.Draw(im)
d.line([(0, 0), (C, 0)], fill="#9d978c", width=2)
d.line([(0, 0), (0, C)], fill="#9d978c", width=2)
im.save(OUT / "concrete.png")
print(sorted(p.name for p in OUT.glob("*.png")))
