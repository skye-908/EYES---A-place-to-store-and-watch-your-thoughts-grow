"""The 任務 widget's pixel pictures (scripts/android-widget/res): white, tinted by EyesWidget.kt.

python3 scripts/build-widget-art.py   (needs Pillow)
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent
RES = ROOT / "android-widget" / "res"
W, NONE, BLACK = (255, 255, 255, 255), (0, 0, 0, 0), (0, 0, 0, 255)


def inside(x, y, n, steps):
    """A square of n with stair corners: steps[i] pixels are cut from row i."""
    x, y = min(x, n - 1 - x), min(y, n - 1 - y)
    return x >= 0 and y >= 0 and not (y < len(steps) and x < steps[y])


def nine(name, steps, edge, px):
    """A 9-patch, stretched in its middle. edge: only a frame this thick."""
    n = 2 * max(len(steps), steps[0]) + 2 * (edge or 0) + 3
    for folder, scale in (("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4)):
        k = px * scale
        im = Image.new("RGBA", (n * k + 2, n * k + 2), NONE)
        for y in range(n):
            for x in range(n):
                on = inside(x, y, n, steps)
                if on and edge:
                    on = any(not inside(x + dx, y + dy, n, steps) for dx in range(-edge, edge + 1) for dy in range(-edge, edge + 1))
                if on:
                    im.paste(W, (1 + x * k, 1 + y * k, 1 + (x + 1) * k, 1 + (y + 1) * k))
        mid = n // 2 * k + 1
        for i in range(mid, mid + k):
            im.putpixel((i, 0), BLACK)
            im.putpixel((0, i), BLACK)
        # Content: the whole of it.
        for i in range(1, n * k + 1):
            im.putpixel((i, n * k + 1), BLACK)
            im.putpixel((n * k + 1, i), BLACK)
        out = RES / f"drawable-{folder}" / f"{name}.9.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        im.save(out, optimize=True)


# Sizes in dp: the window's corners are stairs of 3 dp, a card's of 2 dp.
nine("eyes_widget_bg", (3, 2, 1), None, 3)
nine("eyes_widget_edge", (3, 2, 1), 1, 3)
nine("eyes_widget_card", (1,), None, 3)

# The eye, in pixels.
eye = Image.open(ROOT.parent / "public" / "splash-eye.png").convert("RGBA").getchannel("A")
small = eye.resize((30, 25), Image.BOX).point(lambda a: 255 if a >= 120 else 0)
big = small.resize((30 * 8, 25 * 8), Image.NEAREST)
im = Image.new("RGBA", big.size, (255, 255, 255, 0))
im.putalpha(big)
(RES / "drawable-nodpi").mkdir(parents=True, exist_ok=True)
im.save(RES / "drawable-nodpi" / "eyes_widget_eye.png", optimize=True)

# The dashed line between the kinds of tasks (repeated sideways).
for folder, scale in (("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4)):
    im = Image.new("RGBA", (9 * scale, 3 * scale), NONE)
    im.paste(W, (0, 0, 6 * scale, 3 * scale))
    im.save(RES / f"drawable-{folder}" / "eyes_widget_dash.png", optimize=True)

# A month of 編輯紀錄, for the phone's list of widgets: 7 by 5 days, some with more edits.
DAYS = ["1032104", "0214302", "2401230", "1320041", "0142300"]
im = Image.new("RGBA", (7 * 40 - 8, 5 * 40 - 8), (255, 255, 255, 0))
for y, row in enumerate(DAYS):
    for x, level in enumerate(row):
        im.paste((255, 255, 255, (34, 90, 140, 195, 255)[int(level)]), (x * 40, y * 40, x * 40 + 32, y * 40 + 32))
im.save(RES / "drawable-nodpi" / "eyes_widget_month.png", optimize=True)
