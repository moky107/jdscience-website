#!/usr/bin/env python3
"""Produce lesson 01 The Atom in the JD sample 2D picture style. No 3D."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from gcse_atoms_bonding import the_atom
from gcse_atoms_bonding.narrate import extract_poster, srt_to_vtt
from gcse_foundations import tts as foundations_tts
from gcse_foundations.render import align, encode_lesson, write_srt

ART = Path("/opt/cursor/artifacts")


def render_slide(lesson: dict, slide_id: str, revealed, t: float):
    slide = next(s for s in the_atom.SLIDES if s["id"] == slide_id)
    return the_atom.render_slide(slide)


def produce(artifacts: Path, skip_tts: bool = False) -> dict:
    import gcse_foundations.render as foundations_render
    from PIL import Image
    from gcse_atoms_bonding.sample_style import BG as LIGHT_BG
    from jdscience_video.theme import W, H

    foundations_render.render_slide = render_slide
    foundations_render.TRANSITION = 0
    foundations_render.navy = lambda: Image.new("RGB", (W, H), LIGHT_BG)

    slug = "the-atom"
    source = ROOT / "content/videos" / slug / "source"
    out_dir = ROOT / "content/videos" / slug
    source.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)
    script = SimpleNamespace(slug=slug, title=the_atom.TITLE, spoken=the_atom.SPOKEN)
    original = foundations_tts.BY_SLUG
    try:
        foundations_tts.BY_SLUG = {slug: script}
        transcript_path = source / "transcript.json"
        if skip_tts and transcript_path.exists():
            transcript = json.loads(transcript_path.read_text())
        else:
            transcript = foundations_tts.generate_lesson(slug, source)
            transcript["temporary_voice"] = False
            transcript["engine"] = "elevenlabs-cloned"
            transcript_path.write_text(json.dumps(transcript, indent=2))
    finally:
        foundations_tts.BY_SLUG = original

    lesson = the_atom.lesson_map()
    aligned = align(lesson, transcript)
    (out_dir / "timing_map.json").write_text(json.dumps({
        "slug": slug,
        "duration": aligned["duration"],
        "slides": [{k: s[k] for k in ("id", "t", "aligned", "cue") if k in s} for s in aligned["slides"]],
    }, indent=2))
    srt = out_dir / "jdscience-the-atom.srt"
    write_srt(aligned["words"], srt)
    vtt = srt_to_vtt(srt.read_text())
    (out_dir / "captions.vtt").write_text(vtt)
    artifacts.mkdir(parents=True, exist_ok=True)
    dest = artifacts / "jdscience-the-atom-1080p.mp4"
    audio = Path(transcript.get("audio") or source / "narration_master.m4a")
    if not audio.exists():
        audio = source / "narration_master.mp3"
    work = Path("/tmp/jdscience_atoms_bonding") / slug
    encode_lesson(aligned, audio, dest, work)
    (out_dir / "jdscience-the-atom-1080p.mp4").write_bytes(dest.read_bytes())
    public = ROOT / "public/resources/gcse/chemistry/videos" / slug
    public.mkdir(parents=True, exist_ok=True)
    (public / "captions.vtt").write_text(vtt)
    extract_poster(dest, public / "poster.jpg")
    (source / "voice.json").write_text(json.dumps({
        "engine": "elevenlabs-cloned",
        "temporary": False,
        "notes": "Original JD Science 2D pictures. Narrated with the cloned voice.",
    }, indent=2) + "\n")
    print(json.dumps({"slug": slug, "duration": aligned["duration"], "filename": dest.name}))
    return aligned


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--skip-tts", action="store_true")
    parser.add_argument("--out", type=Path, default=ART)
    args = parser.parse_args(argv)
    produce(args.out, skip_tts=args.skip_tts)


if __name__ == "__main__":
    main()
