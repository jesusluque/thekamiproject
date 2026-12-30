"""The segments and marks of the two displays, as flat polygons in the pixels of the print they replace (x right, y down).

The digits are drawn (seven slanted segments with mitred ends, plus two centre strokes where a letter needs them); the
marks (sound wave, bell, flash, PM, 24H, AUTO, LAP) are drawn at 6x with PIL and cut into rectangles."""
import math

SLANT = 0.05


def cell(x0, y0, x1, y1, th, parts):
    """{segment: polygon}; box of an upright 8, then slanted about its middle."""
    ym, g, h = (y0 + y1) / 2, th * 0.09, th / 2
    k = th * 0.92
    P = {"a": [(x0 + g + th * .12, y0), (x1 - g - th * .12, y0), (x1 - k - g, y0 + k), (x0 + k + g, y0 + k)],
         "d": [(x0 + k + g, y1 - k), (x1 - k - g, y1 - k), (x1 - g - th * .12, y1), (x0 + g + th * .12, y1)],
         "f": [(x0, y0 + g + th * .12), (x0 + k, y0 + k + g), (x0 + k, ym - h * .9 - g), (x0 + h * .7, ym - g), (x0, ym - h * .5 - g)],
         "e": [(x0, ym + h * .5 + g), (x0 + h * .7, ym + g), (x0 + k, ym + h * .9 + g), (x0 + k, y1 - k - g), (x0, y1 - g - th * .12)],
         "b": [(x1, y0 + g + th * .12), (x1, ym - h * .5 - g), (x1 - h * .7, ym - g), (x1 - k, ym - h * .9 - g), (x1 - k, y0 + k + g)],
         "c": [(x1, ym + h * .5 + g), (x1, y1 - g - th * .12), (x1 - k, y1 - k - g), (x1 - k, ym + h * .9 + g), (x1 - h * .7, ym + g)],
         "g": [(x0 + h * .9 + g, ym), (x0 + k + g, ym - h * .85), (x1 - k - g, ym - h * .85), (x1 - h * .9 - g, ym), (x1 - k - g, ym + h * .85), (x0 + k + g, ym + h * .85)]}
    xc, w = (x0 + x1) / 2, h * .92
    P["i"] = [(xc - w, y0 + k + g * 2), (xc + w, y0 + k + g * 2), (xc + w, ym - h - g), (xc - w, ym - h - g)]
    P["l"] = [(xc - w, ym + h + g), (xc + w, ym + h + g), (xc + w, y1 - k - g * 2), (xc - w, y1 - k - g * 2)]
    return {s: [[(x + SLANT * (ym - y), y) for x, y in P[s]]] for s in parts}


def disc(x, y, r, n=20):
    return [[(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n)) for i in range(n)]]


def tick(x, y, h, w):
    return [[(x, y), (x + w, y), (x + w * .35, y + h), (x - w * .35, y + h)]]


def trace(box, draw, k=6):
    """draw(ImageDraw, k) on a k-times canvas -> rectangles."""
    from PIL import Image, ImageDraw
    x0, y0, x1, y1 = box
    im = Image.new("L", (int((x1 - x0) * k), int((y1 - y0) * k)), 0)
    draw(ImageDraw.Draw(im), k)
    W, H = im.size
    px = im.load()
    open_, out = {}, []
    for y in range(H + 1):
        runs, x = [], 0
        while y < H and x < W:
            if px[x, y] > 127:
                a = x
                while x < W and px[x, y] > 127:
                    x += 1
                runs.append((a, x))
            else:
                x += 1
        for r in [r for r in open_ if r not in runs]:
            s = open_.pop(r)
            out.append([(x0 + r[0] / k, y0 + s / k), (x0 + r[1] / k, y0 + s / k), (x0 + r[1] / k, y0 + y / k), (x0 + r[0] / k, y0 + y / k)])
        for r in runs:
            open_.setdefault(r, y)
    return out


def text(box, s):
    """`s` in Helvetica Bold, as wide and as high as the box."""
    from PIL import Image, ImageDraw, ImageFont
    f = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 200, index=1)
    b = f.getbbox(s)
    g = Image.new("L", (b[2] - b[0], b[3] - b[1]), 0)
    ImageDraw.Draw(g).text((-b[0], -b[1]), s, fill=255, font=f)

    def draw(d, k):
        w, h = d.im.size
        d.bitmap((0, 0), g.resize((w, h), Image.LANCZOS), fill=255)
    return trace(box, draw, 4)


def wave(x0, y0, x1, y1):
    def draw(d, k):
        w, h = (x1 - x0) * k, (y1 - y0) * k
        d.pieslice((-h * .42, h * .08, h * .42, h * .92), -90, 90, fill=255)
        for i in range(4):
            x = h * .62 + i * (w - h * .62) / 4
            t = (w - h * .62) / 4 * .5
            r = h * .9
            d.arc((x + t - 2 * r, h / 2 - r, x + t, h / 2 + r), -33 , 33, fill=255, width=int(t))
    return trace((x0, y0, x1, y1), draw)


def bell(x0, y0, x1, y1):
    def draw(d, k):
        w, h = (x1 - x0) * k, (y1 - y0) * k
        t = int(h * .075)
        P = lambda *q: [(w * a, h * b) for a, b in q]                                  # noqa: E731
        d.line(P((.5, .0), (.5, .14)), fill=255, width=t + 2)
        d.line(P((.06, .80), (.24, .64), (.24, .36), (.33, .20), (.5, .14), (.67, .20), (.76, .36), (.76, .64), (.94, .80), (.06, .80), (.24, .64)), fill=255, width=t, joint="curve")
        d.rectangle([w * .42, h * .84, w * .58, h * .98], fill=255)
    return trace((x0, y0, x1, y1), draw)


def flash(x0, y0, x1, y1):
    def draw(d, k):
        w, h = (x1 - x0) * k, (y1 - y0) * k
        q = []
        for i in range(16):
            a = math.pi * 2 * (i + .5) / 16
            r = 1 if (i // 2) % 2 == 0 else .68
            r2 = 1 if ((i // 2) % 2 == 0) else .68
            q.append((w / 2 + (w / 2 - 6) * r * math.cos(a - math.pi / 8), h / 2 + (h / 2 - 6) * r2 * math.sin(a - math.pi / 8)))
        d.line(q + q[:2], fill=255, width=int(h * .07), joint="curve")
        d.rectangle([w * .34, h * .34, w * .66, h * .66], fill=255)
    return trace((x0, y0, x1, y1), draw)


def frame(x0, y0, x1, y1, r, t):
    def draw(d, k):
        d.rounded_rectangle((0, 0, (x1 - x0) * k - 1, (y1 - y0) * k - 1), r * k, outline=255, width=int(t * k))
    return trace((x0, y0, x1, y1), draw, 4)


ALL, LET = "abcdefg", "abcdefgil"


def cells(T):
    out = {}
    for c, (box, th) in T.items():
        for s, p in cell(*box, th, LET if c in ("c1", "c2") else ALL).items():
            out[f"lcd_{c}_{s}"] = p
    return out


def dw5600():
    D = cells({"h1": ((8, 171, 69, 287), 18), "h2": ((90, 171, 151, 287), 18), "m1": ((196, 171, 257, 287), 18), "m2": ((278, 171, 339, 287), 18),
               "s1": ((360, 199, 402, 283), 13), "s2": ((419, 199, 461, 283), 13),
               "w1": ((227, 38, 264, 109), 10.5), "w2": ((275, 38, 312, 109), 10.5), "w3": ((359, 38, 396, 109), 10.5), "w4": ((411, 38, 448, 109), 10.5),
               "c1": ((77, 48, 117, 113), 10), "c2": ((139, 48, 181, 113), 10)})
    D.update(lcd_dash=[[(327, 69), (348, 69), (347, 77), (326, 77)]], lcd_colon=disc(175, 203, 9) + disc(172, 255, 9), lcd_wcolon=disc(337, 58, 5) + disc(335, 90, 5),
             lcd_min_l=tick(171, 168, 20, 9), lcd_min_r=tick(351, 168, 20, 8), lcd_sec_r=tick(364, 168, 20, 8), lcd_auto=text((268, 141, 338, 160), "AUTO"),
             lcd_pm=text((19, 133, 65, 157), "PM"), lcd_wave=wave(14, 49, 59, 70), lcd_bell=bell(22, 78, 51, 111), lcd_flash=flash(383, 143, 446, 187))
    return D, {"lcd_window": frame(208, 18, 475, 131, 12, 2.6)}, (482, 303)


def f91w():
    D = cells({"h1": ((24, 116, 86, 225), 14), "h2": ((107, 116, 164, 225), 14), "m1": ((211, 116, 268, 225), 14), "m2": ((292, 116, 349, 225), 14),
               "s1": ((371, 142, 414, 225), 11), "s2": ((429, 142, 472, 225), 11), "w1": ((384, 38, 420, 94), 8), "w2": ((432, 38, 468, 94), 8),
               "c1": ((181, 38, 215, 89), 7.5), "c2": ((233, 38, 268, 89), 7.5)})
    D.update(lcd_colon=disc(189, 146, 7.5) + disc(186, 196, 7.5), lcd_pm=text((40, 78, 74, 97), "PM"), lcd_h24=text((91, 78, 145, 97), "24H"), lcd_lap=text((300, 78, 346, 97), "LAP"),
             lcd_wave=wave(38, 39, 90, 58), lcd_bell=bell(109, 35, 133, 63))
    return D, {}, (500, 247)
