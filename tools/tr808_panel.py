"""Roland TR-808: the panel's print, drawn from scratch (type and lines) and placed on the model's own controls.

The first build cut the print out of a photograph: ragged letters, legends hanging in the air behind the panel, numbers
under the keys. Usage: python3 tools/tr808_panel.py <copy of package/roland_tr808>   (needs Pillow; run it once, on a
fresh copy). It replaces the print_* cards by two and corrects the rear legends of the input jack.
"""
import math, os, re, sys
from PIL import Image, ImageDraw, ImageFont

D = sys.argv[1]; F = f"{D}/roland_tr808.usda"
s = open(F).read()
if "print_panel_l" in s: sys.exit("already applied")
X0, X1, Y0, Y1, Z = -229.0, 229.0, -140.0, 149.5, 76.03          # the top panel, mm
K = 13.4 * 2                                                      # px per mm while drawing (halved at the end)
GREY, CREAM, ORANGE, DARK, INK = (116, 120, 118), (198, 193, 112), (208, 48, 8), (38, 38, 42), (4, 4, 6)
W, H = round((X1 - X0) * K), round((Y1 - Y0) * K)
im = Image.new("RGBA", (W, H), DARK + (0,)); dr = ImageDraw.Draw(im)
HN = "/System/Library/Fonts/HelveticaNeue.ttc"; JOST = os.path.expanduser("~/Library/Fonts/Jost-VariableFont_wght.ttf")
RND = "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf"
px = lambda x, y: ((x - X0) * K, (Y1 - y) * K)
cache = {}
def font(name, cap):
    k = (name, round(cap, 3))
    if k not in cache:
        size = cap / 0.714 * K
        if name == "jost": f = ImageFont.truetype(JOST, round(size)); f.set_variation_by_axes([430])
        elif name == "rnd": f = ImageFont.truetype(RND, round(size))
        else: f = ImageFont.truetype(HN, round(size), index={"reg": 0, "med": 10, "bold": 1}[name])
        cache[k] = f
    return cache[k]
def text(x, y, t, cap=1.9, col=GREY, f="med", a="m", fit=None):
    """t centred on y (its capitals' middle); fit: the width in mm it must not exceed."""
    fo = font(f, cap); w = dr.textlength(t, font=fo) / K
    if fit and w > fit: return text(x, y, t, cap * fit / w, col, f, a)
    X, Y = px(x, y - cap / 2); dr.text((X, Y), t, font=fo, fill=col + (255,), anchor=a + "s")
def caps(x, y, parts, cap=2.75, col=INK):
    """'Low Tom' as Roland sets it: parts (text, big?) on one baseline, centred on x."""
    fs = [font("med", cap if b else cap * 0.68) for _, b in parts]; ws = [dr.textlength(t, font=f) for (t, _), f in zip(parts, fs)]
    X, Y = px(x, y - cap / 2); X -= sum(ws) / 2
    for (t, _), f, w in zip(parts, fs, ws): dr.text((X, Y), t, font=f, fill=col + (255,), anchor="ls"); X += w
def line(P, w=0.45, col=GREY):
    Q = [px(*p) for p in P]; r = w * K / 2; dr.line(Q, fill=col + (255,), width=round(w * K))
    for q in Q: dr.ellipse((q[0] - r, q[1] - r, q[0] + r, q[1] + r), fill=col + (255,))
def box(x0, y0, x1, y1, col=GREY, r=0.9, w=None, corners=None):
    (a, b), (c, d) = px(min(x0, x1), max(y0, y1)), px(max(x0, x1), min(y0, y1))
    dr.rounded_rectangle((a, b, c, d), r * K, fill=None if w else col + (255,), outline=col + (255,) if w else None, width=round((w or 0) * K), corners=corners)
def dot(x, y, r=0.45, col=GREY): a, b = px(x, y); dr.ellipse((a - r * K, b - r * K, a + r * K, b + r * K), fill=col + (255,))
def ticks(x, y, r0, r1, n=11, w=0.32, sweep=300, col=GREY, dots=False):
    for i in range(n):
        q = math.radians(90 + sweep / 2 - sweep * i / (n - 1)); c, q = math.cos(q), math.sin(q)
        if dots: dot(x + r1 * c, y + r1 * q, w, col)
        else: line([(x + r0 * c, y + r0 * q), (x + r1 * c, y + r1 * q)], w, col)

C = dict(zip("ac bd sd lt mt ht rs cp cb cy oh ch".split(), [-107.7 + 28.01 * i for i in range(12)]))
# ---- power, the rules and the twelve voices
text(-194.2, 144.0, "POWER", 1.9)
box(-182.2, 130.2, -180.4, 131.0, r=0.05); text(-178.9, 130.8, "ON", 1.7, a="l")
box(-182.2, 122.2, -180.4, 124.0, r=0.05); text(-178.9, 123.1, "OFF", 1.7, a="l")
TOP, BOT = 113.4, -39.3
line([(-211, TOP), (214.4, TOP)], 1.5)
for x in [C["ac"] - 14] + [C[c] + 14 for c in "ac bd sd lt mt ht rs cp cb cy oh".split()]: line([(x, TOP - 2), (x, 7.6)], 0.5)
line([(C["ac"] - 14, 9), (C["ac"] - 14, -36.5)], 0.5); line([(214.4, TOP - 2), (214.4, -36.5)], 0.5)
for c, x in C.items(): text(x, 110.7, "LEVEL", 1.7); ticks(x, 98.0, 9.4, 10.8)
def small(c, y, t): text(C[c], y + 10.9, t, 1.9); ticks(C[c], y, 7.0, 8.7)
for c, t in (("bd", "TONE"), ("sd", "TONE"), ("lt", "TUNING"), ("mt", "TUNING"), ("ht", "TUNING"), ("cy", "TONE")): small(c, 67.4, t)
for c, t in (("bd", "DECAY"), ("sd", "SNAPPY"), ("cy", "DECAY"), ("oh", "DECAY")): small(c, 34.8, t)
N = {"ac": [("AC", 1), ("CENT", 0)], "bd": [("B", 1), ("ASS", 0), ("D", 1), ("RUM", 0)], "sd": [("S", 1), ("NARE", 0), ("D", 1), ("RUM", 0)],
     "lt": [("L", 1), ("OW", 0), ("T", 1), ("OM", 0)], "mt": [("M", 1), ("ID", 0), ("T", 1), ("OM", 0)], "ht": [("H", 1), ("I ", 0), ("T", 1), ("OM", 0)],
     "rs": [("R", 1), ("IM", 0), ("S", 1), ("HOT", 0)], "cp": [("HAND", 0), ("C", 1), ("LA", 0), ("P", 1)], "cb": [("C", 1), ("OW", 0), ("B", 1), ("ELL", 0)],
     "cy": [("CY", 1), ("MBAL", 0)], "oh": [("O", 1), ("PEN", 0), ("H", 1), ("IHAT", 0)], "ch": [("C", 1), ("LS'D", 0), ("H", 1), ("IHAT", 0)]}
for c, p in N.items(): box(C[c] - 12.8, 6.9, C[c] + 12.8, 12.6 + 1.2, CREAM, 1.0); caps(C[c], 10.3, p)
U = {"lt": [("L", 1), ("OW", 0), ("C", 1), ("ONGA", 0)], "mt": [("M", 1), ("ID", 0), ("C", 1), ("ONGA", 0)], "ht": [("H", 1), ("I ", 0), ("C", 1), ("ONGA", 0)],
     "rs": [("CL", 1), ("AVES", 0)], "cp": [("MA", 1), ("RACAS", 0)]}
for c, p in U.items(): box(C[c] - 12.8, 28.1, C[c] + 12.8, 35.0, CREAM, 1.0); caps(C[c], 31.5, p)
# ---- the maker's sign and the name
RX = 79.5; h = 11.6; y = 116.2
for i, d in enumerate((0.45, 2.25, 4.05)):                        # Roland's double R: three nested strokes
    x0, x1, yt, yb = RX + d, RX + 22.0 - d, y + h - d, y + d
    if i < 2: line([(x0, y + 0.4), (x0, yt), (x1 - 1.6, yt), (x1, yt - 1.6), (x1, y + h * 0.5 + 1.2 + (0.6 if i else 0)), (x1 - 1.6, y + h * 0.5 + (0.2 if i else -0.4)), (RX + 7.6, y + h * 0.5 + (0.2 if i else -0.4))], 0.95, ORANGE)
line([(RX + 4.05, y + 0.4), (RX + 4.05, y + 5.4), (RX + 6.0, y + 7.6), (RX + 17.4, y + 7.6)], 0.95, ORANGE)
line([(RX + 7.6, y + h * 0.5 - 0.4), (RX + 6.2, y + 4.2), (RX + 6.2, y + 2.6), (RX + 7.4, y + 0.6), (RX + 22, y + 0.6)], 0.95, ORANGE)
line([(RX + 8.2, y + 3.0), (RX + 22, y + 3.0)], 0.95, ORANGE)
text(RX + 24.4, y + h / 2, "Roland", 11.0, ORANGE, "rnd", "l", fit=54.5)
line([(C["ac"] - 11, -21.2), (175.5, -21.2)], 0.6, ORANGE)
fo = font("jost", 8.6)
text(10.6, -13.9, "Rhythm Composer", 8.6, ORANGE, "jost", "l", fit=104); text(127.8, -14.4, "TR-808", 6.4, ORANGE, "jost", "l", fit=30.5)
text(158, -27.0, "Computer Controlled", 4.9, GREY, "jost", "r", fit=60)
# ---- mode: pattern write / play / compose, and the instrument selector
MX, MY, IX, IY = -189.9, 86.0, -145.3, 85.1
box(-204.4, 106.0, -177.6, 110.9, CREAM, 0.3, 0.45); text(-191, 108.4, "PATTERN WRITE", 1.8, CREAM, fit=24)
line([(-204.4, 108.4), (-210.7, 108.4), (-210.7, 54.0), (-197, 54.0)], 0.45, CREAM); line([(-177.6, 108.4), (-168.5, 108.4), (-168.5, 111), (-161.5, 111)], 0.4, CREAM)
text(-145.2, 111.0, "INSTRUMENT-SELECT", 1.55, CREAM, fit=33)
line([(-200, 106), (-200, 104.4), (-207.2, 104.4), (-207.2, 95.4)], 0.4, CREAM)
line([(-200, 104.4), (-196.6, 104.4)], 0.4, CREAM); text(-195.6, 104.0, "2nd PART", 1.45, CREAM, a="l")
text(-209.6, 93.6, "1st", 1.35, CREAM, a="l"); text(-209.6, 91.5, "PART", 1.35, CREAM, a="l", fit=4.2)
box(-181.6, 98.2, -168.4, 104.3, GREY, 0.3, 0.35); text(-175, 102.7, "MANUAL", 1.35); text(-175, 99.9, "PLAY", 1.35)
line([(-184.2, 100.2), (-182.6, 101.2)], 0.35)
text(-173.4, 92.8, "PLAY", 1.5, ORANGE, a="l", fit=5.4); text(-173.4, 87.0, "COM-", 1.5, ORANGE, a="l", fit=5.4); text(-173.4, 84.8, "POSE", 1.5, ORANGE, a="l", fit=5.4)
line([(-207.2, 86), (-206.4, 86)], 0.4, CREAM); line([(-207.6, 84.6), (-207.6, 65.2), (-202.2, 65.2)], 0.4, CREAM)
box(-202.0, 62.7, -178.6, 67.7, CREAM, 0.3, 0.45); text(-190.3, 65.2, "PATTERN CLEAR", 1.7, CREAM, fit=21); line([(-190.4, 62.7), (-190.4, 60.6)], 0.4, CREAM)
text(-197.2, 58.6, "STEP", 1.55, CREAM, a="r"); text(-197.2, 56.2, "NUMBER", 1.55, CREAM, a="r", fit=10.5)
text(-197.2, 51.6, "PRE-", 1.55, CREAM, a="r"); text(-197.2, 49.2, "SCALE", 1.55, CREAM, a="r")
text(-183.8, 58.6, "TRACK", 1.55, ORANGE, a="l"); text(-183.8, 56.2, "CLEAR", 1.55, ORANGE, a="l"); line([(-184, 54), (-171.4, 54), (-171.4, 83.0)], 0.4, ORANGE)
box(-162.6, 105.6, -127.8, 109.4, ORANGE, 0.3, 0.45); text(-145.2, 107.5, "RHYTHM TRACK", 1.75, ORANGE, fit=31)
line([(-162.6, 107.5), (-167.0, 107.5), (-167.0, 95.0), (-173.0, 95.0)], 0.4, ORANGE)
S = ["AC", "BD", "SD", "LT", "MT", "HT", "RS", "CP", "CB", "CY", "OH", "CH"]
for i, t in enumerate(S):
    q = math.radians(255 - 30 * i); c, q = math.cos(q), math.sin(q); bx, by = IX + (18.7 if c > 0 else -18.7), IY + 15.4 * q
    if abs(c) < 0.5: bx, by = IX + (3.9 if c > 0 else -3.9), IY + (18.1 if q > 0 else -17.7)
    box(bx - 3.0, by - 1.7, bx + 3.0, by + 1.7, CREAM, 0.7); text(bx, by, t, 2.0, INK, "med")
line([(-211, 40.6), (-170.2, 40.6), (-170.2, 62.0), (C["ac"] - 14, 62.0)], 0.8)
# ---- auto fill in, tempo, fine, master
AX, AY = -144.9, 43.1
for q, t in ((180, "MANUAL"), (150, "16"), (120, "12"), (60, "8"), (30, "4"), (0, "2")):
    c, z = math.cos(math.radians(q)), math.sin(math.radians(q)); dot(AX + 13.8 * c, AY + 13.8 * z); text(AX + 15.2 * c + (0 if abs(c) > .6 else -.2), AY + 15.4 * z, t, 1.5, a="r" if c < -.3 else "l")
text(AX, 26.6, "MEASURES", 1.6); text(AX, 23.6, "AUTO FILL IN", 1.9)
TX, TY = -184.3, -3.8; ro, ri = 33.2, 27.4
text(TX, 32.4, "TEMPO", 2.2)
a, b = px(TX, TY); dr.ellipse((a - ro * K, b - ro * K, a + ro * K, b + ro * K), fill=GREY + (255,)); dr.ellipse((a - ri * K, b - ri * K, a + ri * K, b + ri * K), fill=DARK + (0,))
for i in range(11):
    q = math.radians(240 - 30 * i); text(TX + 30.4 * math.cos(q), TY + 30.4 * math.sin(q), str(i), 2.3, INK, "med")
FX, FY = -140.4, -9.8; ticks(FX, FY, 0, 9.4, 11, 0.35, dots=True); text(FX - 5.6, FY - 11.0, "SLOW", 1.6, a="r"); text(FX + 5.6, FY - 11.0, "FAST", 1.6, a="l")
VX, VY = 194.7, -14.5; ticks(VX, VY, 0, 14.2, 11, 0.35, dots=True)
for i in range(1, 10):
    q = math.radians(240 - 30 * i); text(VX + 16.2 * math.cos(q), VY + 16.2 * math.sin(q), str(i), 1.5)
text(VX - 7.6, VY - 14.9, "MIN", 1.5, a="r"); text(VX + 7.6, VY - 14.9, "MAX", 1.5, a="l"); text(VX, VY - 18.6, "MASTER VOLUME", 1.9, fit=30)
# ---- the lower half: variation, pre-scale bars, step numbers
line([(-211, BOT), (214.4, BOT)], 1.4)
KX = [-116.0 + 18.64 * i for i in range(16)]; LB, UB = -122.6, -111.6
box(-211, LB, -153, -44.4, GREY, 1.0); box(-160, LB, 98.4, UB, GREY, 1.0); box(102.0, LB, 214.4, UB, GREY, 1.0); box(177.4, LB, 214.4, -44.4, GREY, 1.0)
text(-181.5, -48.0, "BASIC-VARIATION", 1.9, INK, fit=30)
for x, t in ((-189.1, "A"), (-181.5, "AB"), (-174.0, "B")): text(x, -65.6, t, 1.9, INK)
box(-192.2, -73.9, -171.0, -67.7, INK, 0.3); line([(-208.5, -78.3), (-155.2, -78.3)], 0.4, INK)
def arrow(x0, x1, y, h, col, right=True):
    e = 4.2; box(x0 + (0 if right else e), y - h / 2, x1 - (e if right else 0), y + h / 2, col, 0.05)
    t, k = (x1, -1) if right else (x0, 1); m = t + k * e
    dr.polygon([px(t, y), px(m - k * .1, y + h * .5), px(m - k * .1, y - h * .5)], fill=col + (255,))
arrow(-181, -136.5, -117.1, 4.8, INK); text(-161, -117.1, "BASIC RHYTHM", 2.5, GREY, fit=36)
text(-140.1, -44.6, "PRE-SCALE", 1.9, fit=20)
BY = [-48.0 - 8.75 * i for i in range(4)]; BH = 7.9
for i, y in enumerate(BY):
    text(-135.6, -50.9 - 5.4 * i, str(i + 1), 1.5); line([(-134.0, -50.9 - 5.4 * i), (-130.4, -50.9 - 5.4 * i), (-125.4, y), (-123.4, y)], 0.35)
def note(x, y, flag):
    a, b = px(x - 0.5, y - 2.0); dr.ellipse((a - 1.0 * K, b - 0.72 * K, a + 1.0 * K, b + 0.72 * K), fill=INK + (255,)); line([(x + .4, y - 1.9), (x + .4, y + 2.6)], 0.28, INK)
    if flag: line([(x + .4, y + 2.6), (x + 1.6, y + 1.2), (x + 1.7, y), (x + 1.3, y - .7)], 0.34, INK)
def slur(x0, x1, y): line([(x0 + (x1 - x0) * i / 16, y + 0.7 * math.sin(math.pi * i / 16)) for i in range(17)], 0.2, INK)
END = KX[15] + 7.3
def bars(y, n, step, group):                                      # n steps a bar, a note every `step`
    for i in range(0, 16, n):
        for a, b in ([(i, min(i + n, 12)), (12, i + n)] if i < 12 < i + n else [(i, min(i + n, 16))]):
            box(KX[a] - 7.3, y - BH / 2, min(KX[b - 1] + 7.3, END), y + BH / 2, GREY, 0.9)
        for j in range(i, min(i + n, 16), step): note(KX[j], y - .3, group)
        if group and i + step < 16: slur(KX[i] + 2.4, KX[min(i + 2 * step, 15)] + 1, y + 2.6)
bars(BY[0], 3, 1, True); bars(BY[1], 6, 2, True); bars(BY[2], 4, 4, False); bars(BY[3], 8, 8, False)
arrow(-143.6 - 8, -124.6, -79.6, 5.0, GREY); text(-140.4, -79.6, "STEP NO", 2.4, INK, fit=18)
text(-140.8, -93.2, "1st PART", 1.8, fit=17); text(-140.8, -107.9, "2nd PART", 1.8, fit=17)
for i, x in enumerate(KX):
    text(x, -79.7, str(i + 1), 2.3, CREAM, "bold"); text(x, -117.1, str(i + 1 if i < 12 else i - 11), 4.6, INK, "bold")
text(195.4, -47.6, "I/F-VARIATION", 1.8, INK, fit=27); text(191, -61.6, "A", 1.8, INK); text(198.6, -61.6, "B", 1.8, INK)
line([(180, -67.0), (212, -67.0)], 0.4, INK); text(195, -72.6, "INTRO SET", 1.8, INK); line([(181, -75.1), (210, -75.1)], 0.25, INK); text(195, -77.6, "FILL IN TRIGGER", 1.8, INK, fit=28)
arrow(174.8, 212, -117.1, 4.6, INK, False); text(195.6, -117.1, "INTRO/FILL IN", 2.4, GREY, fit=30)

im = im.resize((W // 2, H // 2), Image.LANCZOS); w2 = W // 4
os.makedirs(f"{D}/textures", exist_ok=True)
im.crop((0, 0, w2, H // 2)).save(f"{D}/textures/label_print_panel_l.png", optimize=True)
im.crop((w2, 0, W // 2, H // 2)).save(f"{D}/textures/label_print_panel_r.png", optimize=True)

# ---- the model: two cards in place of the cut-outs
def prim(t, kind, name, at=0):
    i = t.index(f'def {kind} "{name}"', at); j = t.index("{", t.index(")", i) if t[i:i + 200].split("\n")[0].rstrip().endswith("(") else i); d = 0; k = j
    while True:
        d += (t[k] == "{") - (t[k] == "}"); k += 1
        if not d: return i, k
gone = []
i0, i1 = prim(s, "Mesh", "print_legend_0_0"); card = s[i0:i1]; m0, m1 = prim(s, "Material", "print_legend_0_0_mat"); mat = s[m0:m1]
for n in re.findall(r'def Mesh "(print_[a-z]+_\d_\d)"', s):
    for kind, name in (("Mesh", n), ("Material", n + "_mat")):
        a, b = prim(s, kind, name); a = s.rindex("\n", 0, a) + 1; s = s[:a] + s[b:].lstrip("\n")
    gone.append(n)
def make(n, x0, x1):
    f = lambda v: f"{v / 1000:.7g}"
    P = [(x0, Y0), (x1, Y0), (x1, Y1), (x0, Y1)]
    c = card.replace("print_legend_0_0", n)
    c = re.sub(r"extent = \[.*?\]", f"extent = [({f(x0)}, {f(Y0)}, {f(Z)}), ({f(x1)}, {f(Y1)}, {f(Z)})]", c, count=1)
    c = re.sub(r"points = \[.*?\]", "points = [" + ", ".join(f"({f(x)}, {f(y)}, {f(Z)})" for x, y in P) + "]", c, count=1)
    c = re.sub(r"fab:decalSize = \(.*?\)", f"fab:decalSize = ({x1 - x0:g}, {Y1 - Y0:g})", c); c = re.sub(r'fab:src = ".*?"', 'fab:src = "drawn"', c); c = re.sub(r'fab:text = ".*?"', 'fab:text = "panel print"', c)
    m = mat.replace("print_legend_0_0", n).replace("opacityThreshold = 0.15", "opacityThreshold = 0").replace("roughness = 0.35", "roughness = 0.6")
    return c + "\n\n                " + m + "\n\n                "
i, j = prim(s, "Xform", "top_panel_labels") if 'def Xform "top_panel_labels"' in s else prim(s, "Scope", "top_panel_labels")
b = s.index("{", s.index("\n", i)) + 1
s = s[:b] + "\n                " + make("print_panel_l", X0, 0) + make("print_panel_r", 0, X1).rstrip() + "\n" + s[b:]
# rear: INPUT / OUTPUT of the leftmost jack ran over the side cheek: moved in, onto the chassis
for n in ("rear_7", "rear_8", "rear_9"):
    a, b = prim(s, "Mesh", n); q = s[a:b]
    xs = [float(v) for v in re.findall(r"\((-?[\d.]+), 0\.1\d*, 0\.0\d*\)", q)]; dx = max(0, -0.2285 - min(xs))
    q = re.sub(r"\((-?0\.2\d*), (0\.1\d*), (0\.0\d*)\)", lambda m: f"({float(m[1]) + dx:.7g}, {m[2]}, {m[3]})", q); s = s[:a] + q + s[b:]
for f in os.listdir(f"{D}/textures"):
    if re.match(r"label_print_(orange|cream|legend|grey)_\d_\d\.png", f): os.remove(f"{D}/textures/{f}")
open(F, "w").write(s)
print(len(gone), "cut-outs replaced")
