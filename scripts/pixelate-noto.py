# Makes public/notopx: Noto Emoji (2D/png/72) shrunk to the Pixymoji style.
# Usage: python3 scripts/pixelate-noto.py <repo root> public/pixymoji <noto-emoji>/2D/png/72
# (pixelate_mode(path, inner=10) is what the app uses; the main block only draws a comparison sheet.)
import json, sys, os, re, collections
from PIL import Image
root, pixy_dir, noto = sys.argv[1], sys.argv[2], sys.argv[3]
OUT = (28, 22, 45)
# Pixymoji's palette (colours used at least a few times).
cnt = collections.Counter()
for f in os.listdir(pixy_dir):
    if not f.endswith('.png'): continue
    for p in Image.open(os.path.join(pixy_dir, f)).convert('RGBA').get_flattened_data():
        if p[3] > 200: cnt[p[:3]] += 1
PAL = [c for c, n in cnt.most_common() if n >= 25]

def near(c):
    r, g, b = c
    best = None; bd = 1e18
    for q in PAL:
        rm = (r + q[0]) / 2
        d = (2 + rm / 256) * (r - q[0]) ** 2 + 4 * (g - q[1]) ** 2 + (2 + (255 - rm) / 256) * (b - q[2]) ** 2
        if d < bd: bd, best = d, q
    return best

def noto_file(e):
    cps = [f'{ord(ch):04x}' for ch in e if ord(ch) != 0xfe0f]
    p = os.path.join(noto, 'emoji_u' + '_'.join(cps) + '.png')
    return p if os.path.exists(p) else None

def pixelate(path, inner=9, outline=True, palette=True):
    im = Image.open(path).convert('RGBA')
    bb = im.getbbox(); im = im.crop(bb)
    s = max(im.size); sq = Image.new('RGBA', (s, s)); sq.paste(im, ((s - im.width) // 2, (s - im.height) // 2))
    small = sq.resize((inner, inner), Image.Resampling.BOX)
    size = inner + 2 if outline else inner
    out = Image.new('RGBA', (size, size))
    o = 1 if outline else 0
    for y in range(inner):
        for x in range(inner):
            p = small.getpixel((x, y))
            if p[3] >= 110:
                c = near(p[:3]) if palette else p[:3]
                out.putpixel((x + o, y + o), c + (255,))
    if outline:
        src = out.copy()
        for y in range(size):
            for x in range(size):
                if src.getpixel((x, y))[3]: continue
                if any(0 <= x + dx < size and 0 <= y + dy < size and src.getpixel((x + dx, y + dy))[3] and src.getpixel((x + dx, y + dy))[:3] != OUT for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))):
                    out.putpixel((x, y), OUT + (255,))
    return out

if __name__ == '__main__':
    d = json.load(open(root + '/src/data/emoji.json'))
    have = set(re.findall(r'^  "([^"]+)":', open(root + '/src/data/pixymoji.ts').read(), re.M))
    sample = []
    seen_groups = collections.Counter()
    for e in d['emoji']:
        k = e[0].replace('\ufe0f', '')
        if k in have or e[4] == 9: continue
        if seen_groups[e[4]] >= 6: continue
        f = noto_file(e[0])
        if not f: continue
        seen_groups[e[4]] += 1
        sample.append((e[0], f))
    Z = 6
    variants = [('noto', None), ('A 9+outline', dict(inner=9)), ('B 11 no outline', dict(inner=11, outline=False)), ('C 10+outline', dict(inner=10))]
    cell = 13 * Z + 12
    sheet = Image.new('RGBA', (len(sample) * cell + 10, len(variants) * cell + 10), (36, 52, 24, 255))
    for i, (e, f) in enumerate(sample):
        for j, (name, kw) in enumerate(variants):
            if kw is None:
                img = Image.open(f).convert('RGBA').resize((11 * Z, 11 * Z), Image.Resampling.LANCZOS)
            else:
                p = pixelate(f, **kw); img = p.resize((p.width * Z, p.height * Z), Image.Resampling.NEAREST)
            sheet.paste(img, (i * cell + 8, j * cell + 8), img)
    sheet.save('variants.png'); print(len(sample), sheet.size)

def pixelate_mode(path, inner=9, dark_w=2.5, outline=True):
    im = Image.open(path).convert('RGBA')
    bb = im.getbbox(); im = im.crop(bb)
    s = max(im.size); sq = Image.new('RGBA', (s, s)); sq.paste(im, ((s - im.width) // 2, (s - im.height) // 2))
    sq = sq.resize((inner * 8, inner * 8), Image.Resampling.LANCZOS)
    size = inner + (2 if outline else 0); o = 1 if outline else 0
    out = Image.new('RGBA', (size, size))
    cache = {}
    for by in range(inner):
        for bx in range(inner):
            votes = collections.Counter(); clear = 0
            for y in range(by * 8, by * 8 + 8):
                for x in range(bx * 8, bx * 8 + 8):
                    p = sq.getpixel((x, y))
                    if p[3] < 128: clear += 1; continue
                    q = cache.get(p[:3]) or cache.setdefault(p[:3], near(p[:3]))
                    lum = 0.3 * q[0] + 0.59 * q[1] + 0.11 * q[2]
                    votes[q] += dark_w if lum < 90 else 1
            if not votes or clear > 38: continue
            out.putpixel((bx + o, by + o), votes.most_common(1)[0][0] + (255,))
    if outline:
        src = out.copy()
        for y in range(size):
            for x in range(size):
                if src.getpixel((x, y))[3]: continue
                if any(0 <= x + dx < size and 0 <= y + dy < size and src.getpixel((x + dx, y + dy))[3] and src.getpixel((x + dx, y + dy))[:3] != OUT for dx, dy in ((1,0),(-1,0),(0,1),(0,-1))):
                    out.putpixel((x, y), OUT + (255,))
    return out
