#!/usr/bin/env python3
"""Produce Topic 1 2D picture lessons with the Joe-D cloned voice. Not for the website."""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from PIL import Image

from gcse_atoms_bonding.curriculum import SPECS, render_slide as render_from_spec
from gcse_atoms_bonding.narrate import extract_poster, srt_to_vtt
from gcse_atoms_bonding.sample_style import BG as LIGHT_BG
from gcse_foundations import tts as foundations_tts
from gcse_foundations.render import align, encode_lesson, write_srt
from jdscience_video.theme import H, W

ART = Path("/opt/cursor/artifacts")
JOE_D_VOICE = "cLD7tqBWX9ADJcXRRmK0"


def _voice_ok(key: str, voice: str) -> bool:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128"
    payload = json.dumps({"text": "JD Science.", "model_id": foundations_tts.MODEL}).encode()
    req = urllib.request.Request(
        url, data=payload, method="POST",
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg"},
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:
            return resp.status == 200 and len(resp.read()) > 100
    except urllib.error.HTTPError:
        return False


def select_voice() -> str:
    key = (os.environ.get("ELEVENLABS_API_KEY") or "").strip()
    if not key:
        raise SystemExit("ELEVENLABS_API_KEY is missing.")
    if _voice_ok(key, JOE_D_VOICE):
        os.environ["ELEVENLABS_VOICE_ID"] = JOE_D_VOICE
        print("voice=joe-d")
        return "joe-d"
    existing = (os.environ.get("ELEVENLABS_VOICE_ID") or "").strip()
    if existing and _voice_ok(key, existing):
        print("voice=account-clone (joe-d id not on this API key)")
        return "account-clone"
    raise SystemExit("No usable ElevenLabs voice on this API key.")


def render_slide_fn(spec):
    def _render(lesson, slide_id, revealed, t):
        slide = next(s for s in spec["slides"] if s["id"] == slide_id)
        return render_from_spec(spec, slide)
    return _render


def produce_one(slug: str, artifacts: Path, skip_tts: bool = False, voice_label: str = "joe-d") -> dict:
    if slug not in SPECS:
        raise SystemExit(f"unknown slug {slug}")
    spec = SPECS[slug]

    import gcse_foundations.render as foundations_render
    foundations_render.render_slide = render_slide_fn(spec)
    foundations_render.TRANSITION = 0
    foundations_render.navy = lambda: Image.new("RGB", (W, H), LIGHT_BG)

    source = ROOT / "content/videos" / slug / "source"
    out_dir = ROOT / "content/videos" / slug
    source.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)
    script = SimpleNamespace(slug=slug, title=spec["title"], spoken=spec["spoken"])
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
            transcript["voice"] = voice_label
            transcript_path.write_text(json.dumps(transcript, indent=2))
    finally:
        foundations_tts.BY_SLUG = original

    aligned = align(spec, transcript)
    (out_dir / "timing_map.json").write_text(json.dumps({
        "slug": slug,
        "duration": aligned["duration"],
        "slides": [{k: s[k] for k in ("id", "t", "aligned", "cue") if k in s} for s in aligned["slides"]],
    }, indent=2))
    srt = out_dir / f"jdscience-{slug}.srt"
    write_srt(aligned["words"], srt)
    vtt = srt_to_vtt(srt.read_text())
    (out_dir / "captions.vtt").write_text(vtt)
    artifacts.mkdir(parents=True, exist_ok=True)
    dest = artifacts / spec["filename"]
    audio = Path(transcript.get("audio") or source / "narration_master.mp3")
    work = Path("/tmp/jdscience_atoms_bonding") / slug
    encode_lesson(aligned, audio, dest, work)
    (out_dir / spec["filename"]).write_bytes(dest.read_bytes())
    (source / "voice.json").write_text(json.dumps({
        "engine": "elevenlabs-cloned",
        "voice": voice_label,
        "temporary": False,
        "notes": "Original JD Science 2D pictures. Joe-D cloned voice. Not published on the website.",
    }, indent=2) + "\n")
    extract_poster(dest, artifacts / f"{slug}-poster.jpg")
    print(json.dumps({
        "slug": slug,
        "duration": aligned["duration"],
        "filename": dest.name,
        "aligned": sum(1 for s in aligned["slides"] if s["aligned"]),
        "slides": len(aligned["slides"]),
    }))
    return aligned


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slug", choices=sorted(SPECS), default=None)
    parser.add_argument("--skip-tts", action="store_true")
    parser.add_argument("--out", type=Path, default=ART)
    args = parser.parse_args(argv)
    slugs = [args.slug] if args.slug else list(SPECS)
    voice_label = select_voice()
    for slug in slugs:
        produce_one(slug, args.out, skip_tts=args.skip_tts, voice_label=voice_label)


if __name__ == "__main__":
    main()
