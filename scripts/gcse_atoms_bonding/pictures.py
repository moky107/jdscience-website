"""2D picture diagrams for Topic 1. No 3D models."""

from __future__ import annotations

from PIL import Image, ImageDraw

from gcse_atoms_bonding.sample_style import GOLD, INK, MUTED, TEAL, TEAL_DEEP, WHITE, font


def bullets(img: Image.Image, box, items: list[str], size: int = 28) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    y = y0 + 160
    for item in items:
        d.rounded_rectangle((x0 + 70, y, x1 - 70, y + 72), 16, fill=(232, 247, 245))
        d.text((x0 + 100, y + 36), item, font=font("semibold", size), fill=INK, anchor="lm")
        y += 88


def atom(img: Image.Image, box, electrons=3, caption="Nucleus and shells") -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 - 10
    d.ellipse((cx - 210, cy - 210, cx + 210, cy + 210), outline=TEAL, width=5)
    d.ellipse((cx - 130, cy - 130, cx + 130, cy + 130), outline=TEAL, width=5)
    d.ellipse((cx - 36, cy - 36, cx + 36, cy + 36), fill=(90, 196, 150))
    spots = [(-190, 0), (0, -190), (190, 20), (0, 190)][:electrons]
    for dx, dy in spots:
        d.ellipse((cx + dx - 14, cy + dy - 14, cx + dx + 14, cy + dy + 14), fill=GOLD)
    d.text((cx, y1 - 70), caption, font=font("semibold", 26), fill=INK, anchor="mm")


def particle_table(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    rows = [("Particle", "Charge", "Mass"), ("Proton", "+1", "1"), ("Neutron", "0", "1"), ("Electron", "−1", "~1/2000")]
    top = y0 + 160
    cols = [x0 + 90, x0 + 340, x0 + 560]
    for i, row in enumerate(rows):
        y = top + i * 90
        colour = TEAL_DEEP if i == 0 else INK
        weight = "bold" if i == 0 else "regular"
        for x, cell in zip(cols, row):
            d.text((x, y), cell, font=font(weight, 32), fill=colour)
        if i == 0:
            d.line((x0 + 70, y + 40, x1 - 70, y + 40), fill=TEAL, width=3)


def nuclear_symbol(img: Image.Image, box, mass="7", atomic="3", symbol="Li", caption="Nuclear symbol") -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    d.rounded_rectangle((cx - 160, cy - 180, cx + 160, cy + 180), 24, outline=INK, width=6)
    d.text((cx - 110, cy - 110), mass, font=font("bold", 54), fill=INK)
    d.text((cx - 110, cy + 40), atomic, font=font("bold", 54), fill=INK)
    d.text((cx + 20, cy - 20), symbol, font=font("bold", 88), fill=INK, anchor="mm")
    d.text((cx, y1 - 80), caption, font=font("semibold", 26), fill=INK, anchor="mm")


def three_symbols(img: Image.Image, box, items) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx = (x0 + x1) / 2
    y = y0 + 280
    gap = 250
    start = cx - gap
    for i, (mass, atomic, symbol, label) in enumerate(items):
        x = start + i * gap
        d.rounded_rectangle((x - 100, y - 120, x + 100, y + 120), 16, outline=INK, width=4)
        d.text((x - 70, y - 80), mass, font=font("bold", 32), fill=INK)
        d.text((x - 70, y + 30), atomic, font=font("bold", 32), fill=INK)
        d.text((x + 20, y - 10), symbol, font=font("bold", 44), fill=INK, anchor="mm")
        d.text((x, y + 160), label, font=font("semibold", 22), fill=TEAL_DEEP, anchor="mm")


def formula_card(img: Image.Image, box, lines: list[str]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    y = y0 + 220
    for line in lines:
        d.text(((x0 + x1) / 2, y), line, font=font("bold", 36), fill=INK, anchor="mm")
        y += 80


def ion_pair(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    d.text((cx - 180, cy), "Na → Na⁺ + e⁻", font=font("bold", 36), fill=INK, anchor="mm")
    d.text((cx + 160, cy + 90), "Cl + e⁻ → Cl⁻", font=font("bold", 36), fill=TEAL_DEEP, anchor="mm")
    d.text((cx, y1 - 80), "Electrons are transferred", font=font("semibold", 26), fill=MUTED, anchor="mm")


def mgcl2(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    d.rounded_rectangle((cx - 90, cy - 70, cx + 90, cy + 70), 12, outline=TEAL, width=4)
    d.text((cx, cy), "Mg²⁺", font=font("bold", 40), fill=INK, anchor="mm")
    d.rounded_rectangle((cx - 300, cy - 70, cx - 130, cy + 70), 12, outline=INK, width=4)
    d.text((cx - 215, cy), "Cl⁻", font=font("bold", 40), fill=INK, anchor="mm")
    d.rounded_rectangle((cx + 130, cy - 70, cx + 300, cy + 70), 12, outline=INK, width=4)
    d.text((cx + 215, cy), "Cl⁻", font=font("bold", 40), fill=INK, anchor="mm")
    d.text((cx, y1 - 80), "MgCl₂", font=font("semibold", 28), fill=TEAL_DEEP, anchor="mm")


def cl2_share(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    d.ellipse((cx - 230, cy - 120, cx - 10, cy + 120), outline=TEAL, width=5)
    d.ellipse((cx + 10, cy - 120, cx + 230, cy + 120), outline=(40, 90, 170), width=5)
    d.ellipse((cx - 18, cy - 12, cx + 4, cy + 10), fill=TEAL)
    d.ellipse((cx - 4, cy - 12, cx + 18, cy + 10), fill=(40, 90, 170))
    d.text((cx - 120, cy), "Cl", font=font("bold", 36), fill=INK, anchor="mm")
    d.text((cx + 120, cy), "Cl", font=font("bold", 36), fill=INK, anchor="mm")
    d.text((cx, y1 - 80), "One shared pair", font=font("semibold", 26), fill=INK, anchor="mm")


def ammonia(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 - 20
    d.ellipse((cx - 40, cy - 40, cx + 40, cy + 40), outline=TEAL, width=5)
    d.text((cx, cy), "N", font=font("bold", 36), fill=INK, anchor="mm")
    for dx, dy in ((-160, 90), (0, 160), (160, 90)):
        d.line((cx, cy + 20, cx + dx, cy + dy), fill=INK, width=5)
        d.ellipse((cx + dx - 28, cy + dy - 28, cx + dx + 28, cy + dy + 28), outline=GOLD, width=4)
        d.text((cx + dx, cy + dy), "H", font=font("bold", 28), fill=INK, anchor="mm")
    d.text((cx, y1 - 70), "Ammonia NH₃ — picture of the shape", font=font("semibold", 24), fill=INK, anchor="mm")


def lattice(img: Image.Image, box, caption="Regular metal lattice") -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    left, top = x0 + 170, y0 + 180
    for r in range(4):
        for c in range(4):
            x = left + c * 90
            y = top + r * 90
            d.ellipse((x, y, x + 64, y + 64), fill=(70, 120, 210))
    d.text(((x0 + x1) / 2, y1 - 80), caption, font=font("semibold", 26), fill=INK, anchor="mm")


def alloy(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    left, top = x0 + 170, y0 + 180
    sizes = [64, 64, 42, 64, 64, 64, 64, 48, 64, 64, 64, 64, 50, 64, 64, 64]
    i = 0
    for r in range(4):
        for c in range(4):
            s = sizes[i]
            i += 1
            x = left + c * 90 + (64 - s) / 2
            y = top + r * 90 + (64 - s) / 2
            fill = GOLD if s < 60 else (70, 120, 210)
            d.ellipse((x, y, x + s, y + s), fill=fill)
    d.text(((x0 + x1) / 2, y1 - 80), "Different sized atoms in an alloy", font=font("semibold", 26), fill=INK, anchor="mm")


def table_sketch(img: Image.Image, box) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    left, top = x0 + 90, y0 + 180
    for r in range(4):
        for c in range(10):
            x = left + c * 62
            y = top + r * 70 + (40 if r and c < 2 else 0)
            if r == 0 and 2 <= c <= 7:
                continue
            colour = TEAL if (c == 0 or c == 9 or (r and c >= 8)) else (210, 220, 226)
            if c == 0:
                colour = GOLD
            d.rounded_rectangle((x, y, x + 52, y + 52), 6, fill=colour)
    d.text(((x0 + x1) / 2, y1 - 80), "Groups down, periods across", font=font("semibold", 26), fill=INK, anchor="mm")
