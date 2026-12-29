"""2D picture style matching the uploaded JD Science Topic 1 samples. No 3D."""

from __future__ import annotations

from PIL import Image, ImageDraw

from jdscience_video.theme import W, H, font

NAVY = (11, 32, 56)
TEAL = (32, 163, 158)
TEAL_DEEP = (15, 110, 108)
INK = (22, 48, 74)
MUTED = (90, 118, 140)
BG = (232, 240, 244)
WHITE = (255, 255, 255)
GOLD = (201, 148, 36)
DOT_OFF = (196, 210, 216)


def new_light() -> Image.Image:
    return Image.new("RGB", (W, H), BG)


def wrap(draw: ImageDraw.ImageDraw, text: str, fnt, width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for word in words:
        trial = f"{cur} {word}".strip()
        if draw.textlength(trial, font=fnt) <= width:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = word
    if cur:
        lines.append(cur)
    return lines


def header(d: ImageDraw.ImageDraw, number: str, topic: str) -> None:
    d.rectangle((0, 0, W, 88), fill=NAVY)
    d.text((56, 44), "JDScience", font=font("bold", 36), fill=TEAL, anchor="lm")
    d.text((W / 2, 44), f"{number}  /  {topic.upper()}", font=font("semibold", 26), fill=WHITE, anchor="mm")
    d.text((W - 56, 44), "jdscience.co.uk", font=font("medium", 22), fill=TEAL, anchor="rm")


def progress(d: ImageDraw.ImageDraw, page: int, total: int) -> None:
    y = H - 42
    gap = 18
    width = 46
    x0 = 64
    for i in range(total):
        x = x0 + i * (width + gap)
        fill = TEAL_DEEP if i < page else DOT_OFF
        d.rounded_rectangle((x, y, x + width, y + 10), 5, fill=fill)


def title_card(number: str, series: str, title: str) -> Image.Image:
    img = Image.new("RGB", (W, H), NAVY)
    d = ImageDraw.Draw(img)
    cx, cy = W / 2, 250
    d.ellipse((cx - 70, cy - 70, cx + 70, cy + 70), outline=TEAL, width=6)
    d.ellipse((cx - 38, cy - 38, cx + 38, cy + 38), outline=TEAL, width=4)
    d.ellipse((cx - 12, cy - 12, cx + 12, cy + 12), fill=WHITE)
    for dx, dy in ((48, -42), (56, 18), (-52, 36)):
        d.ellipse((cx + dx - 8, cy + dy - 8, cx + dx + 8, cy + dy + 8), fill=GOLD)
    d.text((W / 2, 430), "JDScience", font=font("bold", 72), fill=WHITE, anchor="mm")
    d.text((W / 2, 510), f"CHEMISTRY   /   {number}   ·   {series.upper()}", font=font("semibold", 28), fill=GOLD, anchor="mm")
    d.text((W / 2, 600), title, font=font("bold", 64), fill=WHITE, anchor="mm")
    d.text((W / 2, 720), "jdscience.co.uk", font=font("medium", 32), fill=TEAL, anchor="mm")
    return img


def outro_card() -> Image.Image:
    img = Image.new("RGB", (W, H), NAVY)
    d = ImageDraw.Draw(img)
    d.text((W / 2, 220), "JDScience", font=font("semibold", 32), fill=TEAL, anchor="mm")
    d.text((W / 2, 340), "Thanks for watching", font=font("bold", 64), fill=WHITE, anchor="mm")
    d.text((W / 2, 430), "Subscribe for more GCSE Chemistry lessons.", font=font("regular", 30), fill=WHITE, anchor="mm")
    d.rounded_rectangle((460, 540, 1460, 760), 28, fill=(18, 52, 86))
    d.text((W / 2, 600), "MORE LESSONS", font=font("semibold", 22), fill=GOLD, anchor="mm")
    d.text((W / 2, 660), "jdscience.co.uk", font=font("bold", 40), fill=TEAL, anchor="mm")
    d.text((W / 2, 720), "Original JD Science explanations and revision", font=font("regular", 22), fill=WHITE, anchor="mm")
    return img


def content_slide(
    number: str,
    topic: str,
    page: int,
    total: int,
    heading_text: str,
    body: str,
    diagram,
) -> Image.Image:
    img = new_light()
    d = ImageDraw.Draw(img)
    header(d, number, topic)
    d.rounded_rectangle((56, 128, 900, 980), 28, fill=WHITE)
    diagram(img, (56, 128, 900, 980))
    d.text((980, 170), f"{page:02d}  /  {total:02d}", font=font("semibold", 22), fill=TEAL_DEEP)
    d.text((1120, 170), "CHEMISTRY", font=font("semibold", 22), fill=TEAL_DEEP)
    d.text((980, 240), heading_text, font=font("bold", 52), fill=INK)
    d.rectangle((980, 312, 1120, 320), fill=TEAL)
    y = 360
    for line in wrap(d, body, font("regular", 30), 840):
        d.text((980, y), line, font=font("regular", 30), fill=INK)
        y += 44
    progress(d, page, total)
    return img
