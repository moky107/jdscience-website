# GCSE Chemistry atoms and bonding videos

YouTube pack only. These eight lessons are **not** published on jdscience.co.uk.

Lesson 01 is an original JD Science 2D picture lesson. Lessons 02–08 keep the uploaded JD Science sample visuals and add the cloned ElevenLabs voice on the existing caption timing.

```bash
# Requires ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID.
python3 scripts/gcse_atoms_bonding/produce_atom.py
python3 scripts/gcse_atoms_bonding/narrate.py
python3 scripts/gcse_atoms_bonding/youtube_pack.py
```

Output: `/opt/cursor/artifacts/youtube-upload/` with one 1080p MP4 and one 1280×720 JPEG thumbnail per lesson.
