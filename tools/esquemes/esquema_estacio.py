#!/usr/bin/env python3
"""Esquema de connexió de l'estació ESP32 completa (OLED, BMP280, DHT11 i TEMT6000).

Dibuixa els cables sobre la imatge oficial de la placa (assets/guies/placa-esp32-steamakers.png).
Ús: python3 esquema_estacio.py <placa.png> <sortida.jpg>

Coordenades dels pins mesurades sobre la imatge de la placa (900x667 px).
"""
import sys
from PIL import Image, ImageDraw, ImageFont

BOARD, OUT = sys.argv[1], sys.argv[2]
SS = 3  # supersampling
S = 1.3  # escala de la placa
OX, OY = 420, 70
W, H = 1650, 1010

# --- pins de la placa (coordenades de la imatge) ---
BUS_X = {"GND": 416, "VCC": 445, "SDA": 473.5, "SCL": 502}
BUS_ROW1, BUS_ROW4 = 248.3, 332.3
AN_X = {"G": 417.7, "V": 445.7, "S": 474}
AN_ROW_IO35 = 446.7
AN_LANE_UP, AN_LANE_DN = 433.5, 461.0  # entre files io34/io35 i io35/io4
DIG_X, DIG_Y = 411.7, {"S": 122.7, "V": 152.3, "G": 180.0}

COL = {
    "brown": (120, 72, 30), "red": (220, 38, 38), "orange": (249, 115, 22),
    "yellow": (250, 204, 21), "black": (17, 24, 39), "green": (22, 163, 74),
    "blue": (37, 99, 235),
}


def T(x, y):
    return ((OX + S * x) * SS, (OY + S * y) * SS)


def C(x, y):
    return (x * SS, y * SS)


img = Image.new("RGB", (W * SS, H * SS), "white")
bd = Image.open(BOARD).convert("RGB")
bd = bd.resize((int(bd.width * S * SS), int(bd.height * S * SS)), Image.LANCZOS)
img.paste(bd, (int(OX * SS), int(OY * SS)))
d = ImageDraw.Draw(img)
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FONTB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
f = lambda sz, b=False: ImageFont.truetype(FONTB if b else FONT, sz * SS)


def wire(points, color, w=4):
    pts = [(p[0], p[1]) for p in points]
    for a, b in zip(pts, pts[1:]):
        d.line([a, b], fill=(255, 255, 255), width=(w + 3) * SS)
    for a, b in zip(pts, pts[1:]):
        d.line([a, b], fill=color, width=w * SS)
    r = w * SS / 2
    for p in pts:
        d.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=color)


def ring(p, r=11):
    d.ellipse([p[0] - r * SS, p[1] - r * SS, p[0] + r * SS, p[1] + r * SS],
              outline=COL["blue"], width=3 * SS)


def module(x, y, w, h, fill, title, sub=None, tcolor="white"):
    d.rounded_rectangle([x * SS, y * SS, (x + w) * SS, (y + h) * SS], radius=12 * SS,
                        fill=fill, outline=(30, 30, 30), width=2 * SS)
    d.text(C(x + w / 2, y + 22), title, font=f(22, True), fill=tcolor, anchor="mm")


def pad(x, y, label, side="right"):
    d.rectangle([(x - 7) * SS, (y - 6) * SS, (x + 7) * SS, (y + 6) * SS], fill=(203, 213, 225), outline=(71, 85, 105), width=SS)
    d.text(C(x - 14, y), label, font=f(12, True), fill="white", anchor="rm")


def caption(x, y, line1, line2=None):
    d.text(C(x, y), line1, font=f(17), fill=(31, 41, 55), anchor="lm")
    if line2:
        d.text(C(x, y + 22), line2, font=f(15, True), fill=(37, 99, 235), anchor="lm")


PX = 252  # x dels pins dels mòduls

# ---------------- DHT11 (io18 / D13) ----------------
ys = {k: OY + S * v for k, v in DIG_Y.items()}
module(60, 190, 150, 140, (29, 78, 216), "DHT11")
for k, label, col in (("S", "S", "yellow"), ("V", "V", "red"), ("G", "G", "black")):
    y = ys[k]
    pad(PX, y, label)
    d.line([C(210, y), C(PX - 7, y)], fill=(100, 116, 139), width=3 * SS)
    tgt = T(DIG_X, DIG_Y[k])
    wire([C(PX + 7, y), (tgt[0], C(0, y)[1])], COL[col])
    ring(tgt)
caption(60, 350, "Sensor DHT11", "io18 (D13)")

# ---------------- OLED (BUS I2C, fila 1) ----------------
module(60, 395, 150, 100, (31, 41, 55), "OLED")
oled = [("SCL", "yellow", 325, 300), ("SDA", "orange", 332, 322),
        ("VCC", "red", 339, 344), ("GND", "brown", 346, 366)]
for i, (name, col, lane_board, xj) in enumerate(oled):
    y = 420 + i * 18
    pad(PX, y, name)
    d.line([C(210, y), C(PX - 7, y)], fill=(100, 116, 139), width=3 * SS)
    tgt = T(BUS_X[name], BUS_ROW1)
    wire([C(PX + 7, y), C(xj + 40, y), C(xj + 40, lane_board), (tgt[0], C(0, lane_board)[1]), tgt], COL[col])
    ring(tgt)
caption(60, 515, "Pantalla OLED", "BUS I2C, fila 1")

# ---------------- BMP280 (BUS I2C, fila 4) ----------------
module(60, 565, 150, 85, (124, 58, 237), "BMP280")
bmp = [("GND", "black", 521, 0), ("VCC", "red", 529, 1), ("SDA", "green", 537, 2), ("SCL", "blue", 545, 3)]
for i, (name, col, lane, k) in enumerate(bmp):
    y = 580 + i * 13
    pad(PX, y, name)
    d.line([C(210, y), C(PX - 7, y)], fill=(100, 116, 139), width=3 * SS)
    tgt = T(BUS_X[name], BUS_ROW4)
    xj = 430 + k * 20
    wire([C(PX + 7, y), C(xj, y), C(xj, lane), (tgt[0], C(0, lane)[1]), tgt], COL[col])
    ring(tgt)
caption(60, 670, "Sensor BMP280", "BUS I2C, fila 4")

# ---------------- TEMT6000 (ANALOG io35 / A2) ----------------
yg = OY + S * AN_ROW_IO35
module(60, 740, 150, 90, (31, 41, 55), "TEMT6000")

# Els cables del TEMT6000 surten dels pins del mòdul (a la dreta) i pugen fins al carril.
tem = [("V", 780, "red", AN_LANE_UP, 470), ("G", 798, "black", None, 490), ("S", 816, "yellow", AN_LANE_DN, 510)]
for name, y, col, lane, xj in tem:
    pad(PX, y, name)
    d.line([C(210, y), C(PX - 7, y)], fill=(100, 116, 139), width=3 * SS)
    tgt = T(AN_X[name], AN_ROW_IO35)
    if lane is None:
        pts = [C(PX + 7, y), C(xj, y), C(xj, yg), tgt]
    else:
        ly = OY + S * lane
        pts = [C(PX + 7, y), C(xj, y), C(xj, ly), (tgt[0], C(0, ly)[1]), tgt]
    wire(pts, COL[col])
    ring(tgt)
caption(60, 855, "Sensor de llum TEMT6000", "io35 (A2)")

img = img.resize((W, H), Image.LANCZOS)
img.save(OUT, quality=88, optimize=True)
print("ok", img.size)
