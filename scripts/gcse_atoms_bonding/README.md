# GCSE Chemistry atoms and bonding videos

Eight Topic 1 lessons in the Cognito 2D-picture style. No 3D animation.

Lesson 01 is an original JD Science 2D picture lesson. Lessons 02–08 keep the uploaded JD Science sample visuals and add the cloned ElevenLabs voice on the existing caption timing.

| Lesson | File |
| --- | --- |
| The Atom | `jdscience-the-atom-1080p.mp4` |
| Atomic Theory | `jdscience-atomic-theory-1080p.mp4` |
| Elements and Isotopes | `jdscience-elements-and-isotopes-1080p.mp4` |
| The Periodic Table | `jdscience-the-periodic-table-1080p.mp4` |
| Ions and Ionic Bonding | `jdscience-ions-and-ionic-bonding-1080p.mp4` |
| Covalent Bonds | `jdscience-covalent-bonds-1080p.mp4` |
| Covalent Structures | `jdscience-covalent-structures-1080p.mp4` |
| Metallic Bonding | `jdscience-metallic-bonding-1080p.mp4` |

```bash
# Requires ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID.
python3 scripts/gcse_atoms_bonding/produce_atom.py
python3 scripts/gcse_atoms_bonding/narrate.py
node scripts/publish-gcse-atoms-bonding-videos.mjs
# Copies 1080p MP4s into public/ for same-origin playback.
node scripts/seo/write-gcse-chemistry-video-pages.mjs
```

Do not print secret values. Do not replace the original `visual_master.mp4` frames.
