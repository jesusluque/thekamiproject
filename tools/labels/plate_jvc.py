"""Rating plate of the JVC C-1455: drawn whole, line for line, from a photograph of the real one.
All positions are pixels of that photograph (plate = 5..1775 x 35..1500)."""
from PIL import Image, ImageDraw, ImageFont

HN = "/System/Library/Fonts/HelveticaNeue.ttc"
COND, BLACK, MED = 4, 9, 10
INK = (232, 236, 228, 255)
FOIL = (176, 184, 172, 255)
DARK = (52, 56, 52, 255)
X0, Y0, PW, PH = 5, 35, 1770, 1465
TEXT = ("MODEL NO. C-1455US JVC / AC 120V 60Hz MAX 87W AVG 60W / CAUTION - TO PREVENT ELECTRIC SHOCK, DO NOT REMOVE "
        "COVER. NO USER SERVICEABLE PARTS INSIDE. REFER SERVICING TO QUALIFIED SERVICE PERSONNEL. / WARNING - TO "
        "PREVENT FIRE OR SHOCK HAZARD, DO NOT EXPOSE THIS APPLIANCE TO RAIN OR MOISTURE. / PRODUCT COMPLIES WITH DHHS "
        "RULE 21CFR SUBCHAPTER J APPLICABLE AT THE DATE OF MANUFACTURE. / FCC ID: ASI90Y011 VICTOR COMPANY OF JAPAN, "
        "LTD. MADE IN JAPAN / MANUFACTURED AT IWAI PLANT. VICTOR COMPANY OF JAPAN, LIMITED. 12, 3-CHOME, MORIYA-CHO, "
        "KANAGAWA-KU, YOKOHAMA, 221, JAPAN. / MANUFACTURED JULY 1984 / SERIAL NO 12923398 / UL LISTED 277C VIDEO "
        "EQUIPMENT / CM20002-022")


def draw(width):
    k = width / PW
    im = Image.new("RGBA", (width, round(PH * k)), INK[:3] + (0,))
    d = ImageDraw.Draw(im)
    X = lambda x: (x - X0) * k
    Y = lambda y: (y - Y0) * k

    def line(s, x0, x1, top, bottom, face=COND, fill=INK, stroke=0):
        "one run of capitals that fills x0..x1 and top..bottom, as measured on the photograph"
        f = ImageFont.truetype(HN, 400, index=face)
        l, t, r, b = f.getbbox(s, stroke_width=stroke)
        ct, cb = f.getbbox("H", stroke_width=stroke)[1::2]
        m = Image.new("L", (r - l, max(b, cb) - min(t, ct)), 0)
        ImageDraw.Draw(m).text((-l, -min(t, ct)), s, font=f, fill=255, stroke_width=stroke)
        sy = (bottom - top) * k / (cb - ct)
        m = m.resize((max(1, round((x1 - x0) * k)), max(1, round(m.height * sy))), Image.LANCZOS)
        im.paste(Image.new("RGBA", m.size, fill), (round(X(x0)), round(Y(top) - (ct - min(t, ct)) * sy)), m)

    def box(x0, y0, x1, y1, w, r=0, fill=None):
        d.rounded_rectangle([X(x0), Y(y0), X(x1), Y(y1)], radius=r * k, outline=INK if w else None, width=round(w * k), fill=fill)

    box(38, 48, 1750, 1474, 15, 28)
    line("MODEL NO.", 150, 900, 122, 208, MED)
    line("C-1455US", 930, 1468, 122, 208, MED)
    line("JVC", 1508, 1722, 124, 210, BLACK)
    line("AC", 154, 278, 318, 378, MED); line("120V", 328, 526, 318, 378, MED); line("60Hz", 576, 790, 318, 378, MED)
    line("MAX", 940, 1114, 324, 382, MED); line("87W", 1228, 1402, 326, 384, MED)
    line("AVG", 944, 1114, 396, 454, MED); line("60W", 1226, 1398, 398, 458, MED)
    line("CAUTION", 88, 278, 494, 544); line("-", 290, 304, 508, 544)
    line("TO PREVENT ELECTRIC SHOCK, DO NOT REMOVE COVER. NO USER SERVICEABLE", 320, 1630, 507, 545)
    line("PARTS INSIDE.", 90, 320, 568, 604)
    line("REFER SERVICING TO QUALIFIED SERVICE PERSONNEL.", 90, 966, 628, 664)
    line("WARNING", 90, 292, 684, 734); line("-", 304, 318, 698, 734)
    line("TO PREVENT FIRE OR SHOCK HAZARD, DO NOT EXPOSE THIS APPLIANCE TO RAIN", 334, 1684, 697, 735)
    line("OR MOISTURE.", 90, 320, 756, 792)
    line("PRODUCT COMPLIES WITH DHHS RULE 21CFR", 92, 810, 814, 850)
    line("SUBCHAPTER J APPLICABLE AT THE DATE OF", 92, 818, 870, 906)
    line("MANUFACTURE.", 92, 320, 926, 962)
    box(957, 808, 1560, 1020, 10)
    line("FCC ID:", 980, 1158, 840, 888); line("ASI90Y011", 1272, 1486, 840, 888)
    line("VICTOR COMPANY OF JAPAN, LTD.", 980, 1530, 910, 946)
    line("MADE IN JAPAN", 1236, 1490, 968, 1002)
    line("MANUFACTURED AT IWAI PLANT. VICTOR COMPANY OF JAPAN, LIMITED.", 106, 1356, 1064, 1102)
    line("12, 3-CHOME, MORIYA-CHO, KANAGAWA-KU, YOKOHAMA, 221, JAPAN.", 108, 1338, 1118, 1156)
    line("MANUFACTURED", 206, 588, 1266, 1318); line("SERIAL NO", 210, 482, 1394, 1446)
    box(624, 1206, 1298, 1326, 0, fill=FOIL); box(624, 1336, 1298, 1452, 0, fill=FOIL)
    line("JULY 1984", 734, 1122, 1238, 1286, MED, DARK); line("12923398", 768, 1168, 1374, 1438, MED, DARK)
    d.ellipse([X(1442), Y(1150), X(1578), Y(1280)], outline=INK, width=round(8 * k))
    line("U", 1478, 1506, 1176, 1230); line("L", 1522, 1546, 1206, 1258)
    d.ellipse([X(1412), Y(1242), X(1442), Y(1272)], outline=INK, width=max(2, round(3 * k)))
    line("R", 1421, 1434, 1249, 1266)
    line("LISTED", 1592, 1692, 1134, 1168); line("277C", 1596, 1674, 1188, 1224)
    line("VIDEO EQUIPMENT", 1374, 1654, 1294, 1330)
    line("CM20002-022", 1396, 1618, 1418, 1454)
    return im
