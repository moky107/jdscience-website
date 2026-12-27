"""Lesson 01 The Atom: original JD Science 2D pictures covering the opening atom topic."""

from __future__ import annotations

from PIL import Image, ImageDraw

from gcse_atoms_bonding.sample_style import TEAL, TEAL_DEEP, INK, MUTED, GOLD, WHITE, font, title_card, outro_card, content_slide

OPEN = "Hello and welcome back to JD Science."
CLOSE = (
    "If this explanation has helped, please subscribe to JD Science and visit "
    "j d science dot co dot u k for further explanations and revision resources. "
    "Thank you for watching, and I look forward to seeing you in the next lesson."
)

SPOKEN = "\n\n".join([
    OPEN,
    "In this lesson we look at the structure of the atom. By the end you should be able to name the three subatomic particles, read a nuclear symbol, explain atomic number and mass number, recognise isotopes, and describe how an atom can form a positive ion.",
    "Every atom has a tiny dense nucleus at the centre. The nucleus contains protons and neutrons. Electrons occupy shells around the nucleus.",
    "A proton has a relative charge of plus one and a relative mass of one. A neutron has no charge and a relative mass of one. An electron has a relative charge of minus one, and its mass is about two thousand times smaller than a proton, so we treat the relative mass as nearly zero.",
    "The atomic number is the number of protons. That number decides which element the atom is. Lithium has atomic number three, so every lithium atom has three protons. Four protons would be a different element.",
    "The mass number is the total number of protons and neutrons. For lithium-seven, that total is seven, so there are four neutrons.",
    "In a nuclear symbol, the mass number sits at the top left and the atomic number sits at the bottom left, next to the element symbol.",
    "A neutral atom has the same number of electrons as protons, so the charges cancel. Lithium therefore has three electrons.",
    "Atoms of the same element always have the same proton number, but the neutron number can change. These different versions are called isotopes. Lithium-six has three neutrons, lithium-seven has four, and lithium-eight has five. Only some isotopes are stable. Unstable isotopes can break down and give out radiation.",
    "Electrons sit in shells, which are energy levels around the nucleus. Shells further out have more energy. Neutral lithium has two electrons in the first shell and one in the second shell.",
    "If an electron takes in enough energy, it can jump up to a higher shell. We say the electron is excited. Soon afterwards it falls back down and gives that energy out again as electromagnetic radiation.",
    "If the outer electron takes in even more energy, it can leave the atom completely. The particle then has more protons than electrons, so it has a positive charge. We call this a positive ion. Radiation that can knock electrons off atoms is called ionising radiation.",
    "Before we finish, remember these key ideas. Protons and neutrons sit in the nucleus. Electrons occupy shells. Atomic number is the proton count. Mass number is protons plus neutrons. Isotopes have the same protons but different neutrons. Losing an electron makes a positive ion.",
    CLOSE,
])

TITLE = "The Atom"
NUMBER = "01"
SERIES = "ATOMS & BONDING"
TOTAL = 11


def _atom_diagram(img: Image.Image, box: tuple[int, int, int, int], electrons: int = 3, caption: str = "Nucleus and electron shells") -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 - 20
    d.ellipse((cx - 210, cy - 210, cx + 210, cy + 210), outline=TEAL, width=5)
    d.ellipse((cx - 130, cy - 130, cx + 130, cy + 130), outline=TEAL, width=5)
    d.ellipse((cx - 36, cy - 36, cx + 36, cy + 36), fill=(90, 196, 150))
    d.ellipse((cx - 18, cy - 28, cx + 6, cy - 4), fill=(110, 210, 170))
    d.ellipse((cx - 4, cy - 8, cx + 22, cy + 18), fill=(80, 160, 210))
    spots = [(-190, 0), (0, -190), (190, 20)][:electrons]
    for dx, dy in spots:
        d.ellipse((cx + dx - 14, cy + dy - 14, cx + dx + 14, cy + dy + 14), fill=GOLD)
    d.text((cx, y1 - 70), caption, font=font("semibold", 26), fill=INK, anchor="mm")


def _table_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    rows = [
        ("Particle", "Charge", "Mass"),
        ("Proton", "+1", "1"),
        ("Neutron", "0", "1"),
        ("Electron", "−1", "~ 1/2000"),
    ]
    top = y0 + 140
    col_x = [x0 + 80, x0 + 340, x0 + 560]
    for i, row in enumerate(rows):
        y = top + i * 90
        weight = "bold" if i == 0 else "regular"
        colour = TEAL_DEEP if i == 0 else INK
        for x, cell in zip(col_x, row):
            d.text((x, y), cell, font=font(weight, 32), fill=colour)
        if i == 0:
            d.line((x0 + 70, y + 40, x1 - 70, y + 40), fill=TEAL, width=3)
    d.text(((x0 + x1) / 2, y1 - 90), "Electron mass is treated as nearly zero", font=font("regular", 24), fill=MUTED, anchor="mm")


def _lithium_symbol(img: Image.Image, box: tuple[int, int, int, int], mass: str = "7", caption: str = "Lithium nuclear symbol") -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    d.rounded_rectangle((cx - 160, cy - 180, cx + 160, cy + 180), 24, outline=INK, width=6)
    d.text((cx - 110, cy - 110), mass, font=font("bold", 54), fill=INK)
    d.text((cx - 110, cy + 40), "3", font=font("bold", 54), fill=INK)
    d.text((cx + 20, cy - 20), "Li", font=font("bold", 96), fill=INK, anchor="mm")
    d.text((cx, y1 - 80), caption, font=font("semibold", 26), fill=INK, anchor="mm")


def _mini_symbol(d: ImageDraw.ImageDraw, cx: float, cy: float, mass: str) -> None:
    d.rounded_rectangle((cx - 110, cy - 130, cx + 110, cy + 130), 18, outline=INK, width=5)
    d.text((cx - 72, cy - 78), mass, font=font("bold", 36), fill=INK)
    d.text((cx - 72, cy + 28), "3", font=font("bold", 36), fill=INK)
    d.text((cx + 18, cy - 10), "Li", font=font("bold", 54), fill=INK, anchor="mm")


def _isotopes_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx = (x0 + x1) / 2
    items = [("6", "3 n"), ("7", "4 n"), ("8", "5 n")]
    y = y0 + 280
    gap = 250
    start = cx - gap
    for i, (mass, neutrons) in enumerate(items):
        x = start + i * gap
        _mini_symbol(d, x, y, mass)
        d.text((x, y + 170), neutrons, font=font("semibold", 24), fill=TEAL_DEEP, anchor="mm")
    d.text((cx, y1 - 80), "Same protons, different neutrons", font=font("semibold", 26), fill=INK, anchor="mm")


def _shells_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    _atom_diagram(img, box, electrons=3, caption="Energy levels around the nucleus")
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    d.text(((x0 + x1) / 2, y0 + 70), "2, 1", font=font("bold", 40), fill=TEAL_DEEP, anchor="mm")


def _excitation_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 - 10
    d.ellipse((cx - 200, cy - 200, cx + 200, cy + 200), outline=TEAL, width=5)
    d.ellipse((cx - 120, cy - 120, cx + 120, cy + 120), outline=TEAL, width=5)
    d.ellipse((cx - 32, cy - 32, cx + 32, cy + 32), fill=(90, 196, 150))
    d.ellipse((cx - 118, cy - 14, cx - 90, cy + 14), fill=GOLD)
    d.ellipse((cx + 176, cy - 14, cx + 204, cy + 14), fill=GOLD)
    d.line((cx - 70, cy - 40, cx + 150, cy - 40), fill=GOLD, width=4)
    d.polygon([(cx + 150, cy - 40), (cx + 128, cy - 54), (cx + 128, cy - 26)], fill=GOLD)
    d.text((cx, cy - 70), "excited", font=font("semibold", 24), fill=GOLD, anchor="mm")
    d.text((cx, y1 - 80), "Electron jumps up, then falls back", font=font("semibold", 26), fill=INK, anchor="mm")


def _ion_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2 - 40
    d.ellipse((cx - 150, cy - 150, cx + 150, cy + 150), outline=TEAL, width=5)
    d.ellipse((cx - 32, cy - 32, cx + 32, cy + 32), fill=(90, 196, 150))
    d.ellipse((cx + 210, cy - 90, cx + 238, cy - 62), fill=GOLD)
    d.line((cx + 120, cy - 40, cx + 200, cy - 76), fill=MUTED, width=4)
    d.polygon([(cx + 200, cy - 76), (cx + 176, cy - 70), (cx + 188, cy - 52)], fill=MUTED)
    d.text((cx, cy + 190), "positive ion", font=font("bold", 36), fill=INK, anchor="mm")
    d.text((cx, y1 - 80), "Outer electron leaves the atom", font=font("semibold", 26), fill=INK, anchor="mm")


def _aims_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, _, _ = box
    items = [
        "Name the three particles",
        "Read a nuclear symbol",
        "Explain isotopes",
        "Describe a positive ion",
    ]
    y = y0 + 180
    for i, item in enumerate(items, 1):
        d.ellipse((x0 + 90, y, x0 + 124, y + 34), fill=TEAL)
        d.text((x0 + 107, y + 17), str(i), font=font("bold", 18), fill=WHITE, anchor="mm")
        d.text((x0 + 150, y + 17), item, font=font("regular", 30), fill=INK, anchor="lm")
        y += 90


def _recap_diagram(img: Image.Image, box: tuple[int, int, int, int]) -> None:
    d = ImageDraw.Draw(img)
    x0, y0, _, _ = box
    items = [
        "Nucleus: protons and neutrons",
        "Electrons in energy-level shells",
        "Atomic number = protons",
        "Mass number = protons + neutrons",
        "Isotopes differ in neutrons",
        "Lost electron → positive ion",
    ]
    y = y0 + 140
    for item in items:
        d.rounded_rectangle((x0 + 70, y, x0 + 770, y + 70), 16, fill=(232, 247, 245))
        d.text((x0 + 100, y + 35), item, font=font("semibold", 26), fill=INK, anchor="lm")
        y += 82


SLIDES = [
    {"id": "intro", "cue": "Hello and welcome back to JD Science", "kind": "title"},
    {"id": "aims", "cue": "By the end you should be able", "kind": "content",
     "heading": "Lesson aims", "body": "Particles, nuclear symbols, isotopes, and how an atom can form a positive ion.", "diagram": _aims_diagram, "page": 1},
    {"id": "structure", "cue": "Every atom has a tiny dense nucleus", "kind": "content",
     "heading": "The atom", "body": "A dense nucleus of protons and neutrons, with electrons in shells around it.", "diagram": _atom_diagram, "page": 2},
    {"id": "particles", "cue": "A proton has a relative charge", "kind": "content",
     "heading": "Subatomic particles", "body": "Charge and relative mass. The electron is about two thousand times lighter than a proton.", "diagram": _table_diagram, "page": 3},
    {"id": "atomic_number", "cue": "The atomic number is the number of protons", "kind": "content",
     "heading": "Atomic number", "body": "Atomic number is the proton count. It identifies the element. Lithium is 3.", "diagram": lambda im, box: _lithium_symbol(im, box, "7"), "page": 4},
    {"id": "mass_number", "cue": "The mass number is the total", "kind": "content",
     "heading": "Mass number", "body": "Mass number is protons plus neutrons. Lithium-7 has four neutrons.", "diagram": lambda im, box: _lithium_symbol(im, box, "7", "Mass number 7, atomic number 3"), "page": 5},
    {"id": "symbol", "cue": "In a nuclear symbol, the mass number sits", "kind": "content",
     "heading": "Nuclear symbol", "body": "Mass number at the top left, atomic number at the bottom left, beside the symbol.", "diagram": lambda im, box: _lithium_symbol(im, box, "7"), "page": 6},
    {"id": "isotopes", "cue": "These different versions are called isotopes", "kind": "content",
     "heading": "Isotopes", "body": "Same number of protons, different numbers of neutrons. Lithium-6, 7 and 8 are examples.", "diagram": _isotopes_diagram, "page": 7},
    {"id": "shells", "cue": "Electrons sit in shells, which are energy levels", "kind": "content",
     "heading": "Electron shells", "body": "Shells are energy levels. Neutral lithium is 2, 1. Outer shells have more energy.", "diagram": _shells_diagram, "page": 8},
    {"id": "excitation", "cue": "If an electron takes in enough energy", "kind": "content",
     "heading": "Excited electrons", "body": "An electron can jump up a shell, then fall back and give out electromagnetic radiation.", "diagram": _excitation_diagram, "page": 9},
    {"id": "ions", "cue": "If the outer electron takes in even more energy", "kind": "content",
     "heading": "Positive ions", "body": "If an electron leaves, protons outnumber electrons. That particle is a positive ion.", "diagram": _ion_diagram, "page": 10},
    {"id": "recap", "cue": "remember these key ideas", "kind": "content",
     "heading": "Key ideas", "body": "Keep these points for the next lessons on isotopes, the periodic table and bonding.", "diagram": _recap_diagram, "page": 11},
    {"id": "outro", "cue": "please subscribe to JD Science", "kind": "outro"},
]


def render_slide(slide: dict) -> Image.Image:
    kind = slide["kind"]
    if kind == "title":
        return title_card(NUMBER, SERIES, TITLE)
    if kind == "outro":
        return outro_card()
    return content_slide(
        NUMBER,
        "THE ATOM",
        slide["page"],
        TOTAL,
        slide["heading"],
        slide["body"],
        slide["diagram"],
    )


def lesson_map() -> dict:
    return {
        "slug": "the-atom",
        "title": TITLE,
        "filename": "jdscience-the-atom-1080p.mp4",
        "pages": TOTAL,
        "slides": [{"id": s["id"], "cue": s["cue"], "kind": s["kind"]} for s in SLIDES],
        "reveals": [],
        "animate": set(),
        "spoken": SPOKEN,
    }
