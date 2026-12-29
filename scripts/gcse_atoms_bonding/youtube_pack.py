#!/usr/bin/env python3
"""Build YouTube-ready 1280x720 thumbnails and copy MP4s into artifacts. Not for the website."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from PIL import Image, ImageDraw

from gcse_atoms_bonding.lessons import LESSONS
from gcse_atoms_bonding.sample_style import GOLD, NAVY, TEAL, WHITE, font, wrap

ART = Path("/opt/cursor/artifacts")
OUT = ART / "youtube-upload"
TW, TH = 1280, 720

# A frame that shows the 2D diagram card, not the title or outro.
FRAME_AT = {
    "the-atom": 50,
    "atomic-theory": 40,
    "elements-and-isotopes": 70,
    "the-periodic-table": 45,
    "ions-and-ionic-bonding": 25,
    "covalent-bonds": 40,
    "covalent-structures": 80,
    "metallic-bonding": 50,
}


def run(cmd: list[str]) -> None:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or "")[-2000:])


def extract_frame(src: Path, dest: Path, seconds: float) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", f"{seconds}", "-i", str(src),
        "-frames:v", "1", "-q:v", "2", str(dest),
    ])


def crop_diagram(frame: Image.Image) -> Image.Image:
    # JD sample slides put the picture card on the left.
    box = (90, 175, 860, 940)
    return frame.crop(box)


def thumbnail(title: str, number: str, diagram: Image.Image) -> Image.Image:
    img = Image.new("RGB", (TW, TH), NAVY)
    d = ImageDraw.Draw(img)
    card = Image.new("RGB", (560, 560), WHITE)
    diagram = diagram.convert("RGB")
    diagram.thumbnail((520, 520), Image.Resampling.LANCZOS)
    ox = (560 - diagram.width) // 2
    oy = (560 - diagram.height) // 2
    card.paste(diagram, (ox, oy))
    mask = Image.new("L", card.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 559, 559), 28, fill=255)
    img.paste(card, (70, 80), mask)

    d.text((690, 110), "JDScience", font=font("bold", 36), fill=TEAL, anchor="lt")
    d.text((690, 160), "GCSE CHEMISTRY", font=font("semibold", 22), fill=GOLD, anchor="lt")
    y = 230
    for line in wrap(d, title, font("bold", 54), 520):
        d.text((690, y), line, font=font("bold", 54), fill=WHITE, anchor="lt")
        y += 70
    d.rectangle((690, y + 8, 820, y + 16), fill=TEAL)
    d.text((690, 620), f"{number}  /  08", font=font("semibold", 28), fill=TEAL, anchor="lt")
    d.text((1210, 620), "jdscience.co.uk", font=font("medium", 22), fill=TEAL, anchor="rt")
    return img


def find_mp4(slug: str, filename: str) -> Path:
    candidates = [
        ART / filename,
        ROOT / "content/videos" / slug / filename,
        ROOT / "public/resources/gcse/chemistry/videos" / slug / filename,
    ]
    for path in candidates:
        if path.exists():
            return path
    raise SystemExit(f"missing mp4 for {slug}")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    work = Path("/tmp/jdscience_youtube_thumbs")
    work.mkdir(parents=True, exist_ok=True)
    for lesson in LESSONS:
        src = find_mp4(lesson.slug, lesson.filename)
        frame_path = work / f"{lesson.slug}.jpg"
        extract_frame(src, frame_path, FRAME_AT[lesson.slug])
        diagram = crop_diagram(Image.open(frame_path))
        thumb = thumbnail(lesson.title, lesson.number, diagram)
        dest_mp4 = OUT / f"JDScience-GCSE-Chemistry-{lesson.number}-{lesson.slug}.mp4"
        dest_jpg = OUT / f"JDScience-GCSE-Chemistry-{lesson.number}-{lesson.slug}-thumbnail.jpg"
        shutil.copy2(src, dest_mp4)
        thumb.save(dest_jpg, quality=92, optimize=True)
        print(f"{lesson.number} {dest_mp4.name} {dest_mp4.stat().st_size} thumb={dest_jpg.stat().st_size}")


if __name__ == "__main__":
    main()
