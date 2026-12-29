#!/usr/bin/env python3
"""Add JD cloned-voice narration to existing Topic 1 visuals.

Keeps every video frame. Spoken text comes from the embedded captions,
timed to those caption windows. Never prints secrets.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT / "scripts") not in sys.path:
    sys.path.insert(0, str(ROOT / "scripts"))

from gcse_atoms_bonding.lessons import BY_SLUG, LESSONS
from gcse_foundations import tts as foundations_tts

ART = Path("/opt/cursor/artifacts")
VIDEO_DURATION_PAD = 0.05
MAX_TEMPO = 1.35
MIN_GROUP_S = 3.5
ABBREV = re.compile(r"^(?:[A-Z]\.|BC\.|AD\.|Mr\.|Dr\.|e\.g\.|i\.e\.)$")
PRONUNCIATION = (
    (re.compile(r"\bJ\.\s*J\.\s*Thomson\b"), "J J Thomson"),
    (re.compile(r"\bMgCl[₂2]\b"), "M G C L two"),
    (re.compile(r"\bSiO[₂2]\b"), "silicon dioxide"),
)


def run(cmd: list[str]) -> None:
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "")[-2000:]
        raise RuntimeError(f"command failed: {cmd[0]}: {err}")


def probe_duration(path: Path) -> float:
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        check=True,
        capture_output=True,
        text=True,
    )
    return float(proc.stdout.strip())


def parse_timestamp(value: str) -> float:
    hms, ms = value.replace(",", ".").rsplit(".", 1)
    hours, minutes, seconds = hms.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + int(seconds) + int(ms) / 1000


def parse_srt(path: Path) -> list[dict]:
    raw = path.read_text(encoding="utf-8").replace("\r\n", "\n").strip()
    cues: list[dict] = []
    for block in re.split(r"\n\s*\n", raw):
        lines = [line for line in block.split("\n") if line.strip()]
        if len(lines) < 2:
            continue
        match = re.search(r"(\d{2}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}[,.]\d{3})", lines[1] if "-->" in lines[1] else lines[0])
        if not match:
            continue
        text_lines = lines[2:] if "-->" in lines[1] else lines[1:]
        text = " ".join(part.strip() for part in text_lines if part.strip())
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        cues.append({
            "start": parse_timestamp(match.group(1)),
            "end": parse_timestamp(match.group(2)),
            "text": text,
        })
    return cues


def prepare_spoken(text: str) -> str:
    out = text
    for pattern, repl in PRONUNCIATION:
        out = pattern.sub(repl, out)
    return out


def ends_sentence(text: str) -> bool:
    stripped = text.strip()
    if ABBREV.match(stripped):
        return False
    if re.search(r"\b[A-Z]\.$", stripped):
        return False
    return stripped.endswith((".", "!", "?"))


def group_cues(cues: list[dict]) -> list[dict]:
    groups: list[list[dict]] = []
    buf: list[dict] = []
    for cue in cues:
        buf.append(cue)
        duration = buf[-1]["end"] - buf[0]["start"]
        if ends_sentence(buf[-1]["text"]) and duration >= MIN_GROUP_S:
            groups.append(buf)
            buf = []
    if buf:
        if groups:
            groups[-1].extend(buf)
        else:
            groups.append(buf)
    merged = []
    for group in groups:
        text = " ".join(item["text"] for item in group)
        merged.append({
            "start": group[0]["start"],
            "end": group[-1]["end"],
            "text": re.sub(r"\s+", " ", text).strip(),
            "spoken": prepare_spoken(re.sub(r"\s+", " ", text).strip()),
        })
    return merged


def fit_clip(src: Path, dest: Path, target: float) -> None:
    actual = probe_duration(src)
    dest.parent.mkdir(parents=True, exist_ok=True)
    if actual <= 0.05:
        run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
            "-t", f"{max(target, 0.05):.3f}", "-c:a", "pcm_s16le", str(dest),
        ])
        return
    if actual <= target + 0.03:
        pad = max(0.0, target - actual)
        run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(src),
            "-af", f"apad=pad_dur={pad:.3f}",
            "-t", f"{target:.3f}", "-c:a", "pcm_s16le", str(dest),
        ])
        return
    tempo = min(actual / target, MAX_TEMPO)
    filters = []
    remaining = tempo
    while remaining > 2.0:
        filters.append("atempo=2.0")
        remaining /= 2.0
    filters.append(f"atempo={remaining:.5f}")
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(src),
        "-af", ",".join(filters),
        "-t", f"{target:.3f}", "-c:a", "pcm_s16le", str(dest),
    ])


def srt_to_vtt(srt_text: str) -> str:
    body = re.sub(r"(\d{2}:\d{2}:\d{2}),(\d{3})", r"\1.\2", srt_text.replace("\r\n", "\n"))
    return f"WEBVTT\n\n{body.strip()}\n"


def extract_poster(video: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", "8", "-i", str(video), "-update", "1", "-frames:v", "1", "-q:v", "4", str(dest),
    ])


def synthesise_groups(slug: str, groups: list[dict], work: Path) -> list[Path]:
    key, voice = foundations_tts._secrets()
    request_ids: list[str] = []
    previous_text = ""
    parts: list[Path] = []
    for i, group in enumerate(groups):
        spoken = group["spoken"]
        print(f"  {slug} clip {i + 1}/{len(groups)} chars={len(spoken)} window={group['end'] - group['start']:.2f}s")
        next_text = groups[i + 1]["spoken"] if i + 1 < len(groups) else ""
        result = foundations_tts.tts_chunk(key, voice, spoken, request_ids, previous_text, next_text)
        raw = work / f"raw_{i:03d}.mp3"
        raw.write_bytes(result["audio"])
        wav = work / f"raw_{i:03d}.wav"
        run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw), "-ac", "1", "-ar", "44100", "-c:a", "pcm_s16le", str(wav),
        ])
        fitted = work / f"fit_{i:03d}.wav"
        fit_clip(wav, fitted, group["end"] - group["start"])
        parts.append(fitted)
        if result.get("request_id"):
            request_ids.append(result["request_id"])
        previous_text = spoken
        time.sleep(0.25)
    return parts


def concat_groups(groups: list[dict], parts: list[Path], duration: float, dest_wav: Path) -> None:
    work = dest_wav.parent
    pieces: list[Path] = []
    cursor = 0.0
    for group, part in zip(groups, parts):
        gap = group["start"] - cursor
        if gap > 0.02:
            silence = work / f"gap_{len(pieces):03d}.wav"
            run([
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
                "-t", f"{gap:.3f}", "-c:a", "pcm_s16le", str(silence),
            ])
            pieces.append(silence)
            cursor += gap
        pieces.append(part)
        cursor = group["end"]
    tail = duration - cursor
    if tail > 0.02:
        silence = work / "tail.wav"
        run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono",
            "-t", f"{tail:.3f}", "-c:a", "pcm_s16le", str(silence),
        ])
        pieces.append(silence)
    list_path = work / "concat.txt"
    list_path.write_text("".join(f"file '{piece}'\n" for piece in pieces))
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(list_path),
        "-c", "copy", str(dest_wav),
    ])


def mux(visual: Path, audio: Path, dest: Path, duration: float) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(visual), "-i", str(audio),
        "-map", "0:v:0", "-map", "1:a:0",
        "-vf", "scale=1920:1080:flags=lanczos,fps=30,format=yuv420p",
        "-c:v", "libx264", "-preset", "fast", "-crf", "18",
        "-c:a", "aac", "-b:a", "192k",
        "-t", f"{duration:.3f}",
        "-movflags", "+faststart",
        str(dest),
    ])


def produce(slug: str, artifacts: Path, skip_tts: bool = False) -> dict:
    lesson = BY_SLUG[slug]
    out_dir = ROOT / "content/videos" / slug
    source = out_dir / "source"
    visual = source / "visual_master.mp4"
    srt_path = out_dir / f"jdscience-{slug}.srt"
    if not visual.exists():
        raise SystemExit(f"missing visuals for {slug}: {visual}")
    if not srt_path.exists():
        raise SystemExit(f"missing captions for {slug}: {srt_path}")
    cues = parse_srt(srt_path)
    groups = group_cues(cues)
    duration = probe_duration(visual)
    work = Path("/tmp/jdscience_atoms_bonding") / slug
    work.mkdir(parents=True, exist_ok=True)
    wav = source / "narration_timeline.wav"
    if skip_tts and wav.exists():
        print(f"{slug}: reusing existing timeline wav")
    else:
        parts = synthesise_groups(slug, groups, work)
        concat_groups(groups, parts, duration, wav)
        mp3 = source / "narration_master.mp3"
        m4a = source / "narration_master.m4a"
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav), "-c:a", "libmp3lame", "-b:a", "128k", str(mp3)])
        run(["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(wav), "-c:a", "aac", "-b:a", "192k", str(m4a)])
        (source / "transcript.json").write_text(json.dumps({
            "slug": slug,
            "title": lesson.title,
            "duration": round(duration, 3),
            "full_text": " ".join(g["text"] for g in groups),
            "groups": len(groups),
            "cues": len(cues),
            "model": foundations_tts.MODEL,
            "temporary_voice": False,
            "engine": "elevenlabs-cloned",
        }, indent=2))
        (source / "voice.json").write_text(json.dumps({
            "engine": "elevenlabs-cloned",
            "temporary": False,
            "notes": "Narrated with the JD Science cloned voice. Visuals unchanged.",
        }, indent=2) + "\n")
    artifacts.mkdir(parents=True, exist_ok=True)
    dest = artifacts / lesson.filename
    mux(visual, wav, dest, duration)
    repo_mp4 = out_dir / lesson.filename
    repo_mp4.write_bytes(dest.read_bytes())
    vtt = srt_to_vtt(srt_path.read_text(encoding="utf-8"))
    (out_dir / "captions.vtt").write_text(vtt)
    (artifacts / f"jdscience-{slug}.vtt").write_text(vtt)
    public_dir = ROOT / "public/resources/gcse/chemistry/videos" / slug
    public_dir.mkdir(parents=True, exist_ok=True)
    (public_dir / "captions.vtt").write_text(vtt)
    extract_poster(dest, public_dir / "poster.jpg")
    extract_poster(dest, artifacts / f"{slug}-poster.jpg")
    info = {
        "slug": slug,
        "title": lesson.title,
        "duration": round(probe_duration(dest), 3),
        "cues": len(cues),
        "groups": len(groups),
        "filename": lesson.filename,
        "has_audio": True,
    }
    print(json.dumps(info))
    return info


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--slug", choices=sorted(BY_SLUG), default=None)
    parser.add_argument("--skip-tts", action="store_true")
    parser.add_argument("--out", type=Path, default=ART)
    args = parser.parse_args(argv)
    slugs = [args.slug] if args.slug else [
        lesson.slug for lesson in LESSONS
        if (ROOT / "content/videos" / lesson.slug / "source" / "visual_master.mp4").exists()
    ]
    for slug in slugs:
        produce(slug, args.out, skip_tts=args.skip_tts)


if __name__ == "__main__":
    main()
