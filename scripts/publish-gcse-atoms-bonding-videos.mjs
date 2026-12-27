#!/usr/bin/env node
/**
 * Copy Topic 1 atoms-and-bonding MP4s into public/ for same-origin playback.
 * Writes VTT captions and JPEG posters. Never prints secret values.
 */
import { execFile } from "node:child_process";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { GCSE_CHEMISTRY_ATOMS_BONDING_VIDEOS } from "../src/gcseChemistryVideos.js";
import { srtToVtt } from "./publish-gcse-foundations-videos.mjs";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACTS = "/opt/cursor/artifacts";

async function extractPoster(src, dest) {
  await mkdir(path.dirname(dest), { recursive: true });
  await execFileAsync("ffmpeg", [
    "-y", "-hide_banner", "-loglevel", "error",
    "-ss", "8",
    "-i", src,
    "-update", "1",
    "-frames:v", "1",
    "-q:v", "4",
    dest,
  ]);
}

async function main() {
  for (const item of GCSE_CHEMISTRY_ATOMS_BONDING_VIDEOS) {
    const mp4Candidates = [
      path.join(ARTIFACTS, item.file_name),
      path.join(ROOT, "content/videos", item.topicSlug, item.file_name),
    ];
    let mp4 = null;
    for (const candidate of mp4Candidates) {
      try {
        await access(candidate);
        mp4 = candidate;
        break;
      } catch {
        /* next */
      }
    }
    if (!mp4) throw new Error(`Missing MP4 for ${item.title}`);
    const srtCandidates = [
      path.join(ARTIFACTS, `jdscience-${item.topicSlug}.srt`),
      path.join(ROOT, "content/videos", item.topicSlug, `jdscience-${item.topicSlug}.srt`),
    ];
    let srtPath = null;
    for (const candidate of srtCandidates) {
      try {
        await access(candidate);
        srtPath = candidate;
        break;
      } catch {
        /* next */
      }
    }
    if (!srtPath) throw new Error(`Missing SRT for ${item.title}`);
    const publicDir = path.join(ROOT, "public/resources/gcse/chemistry/videos", item.topicSlug);
    await mkdir(publicDir, { recursive: true });
    await copyFile(mp4, path.join(publicDir, item.file_name));
    await writeFile(path.join(publicDir, "captions.vtt"), srtToVtt(await readFile(srtPath, "utf8")));
    await extractPoster(mp4, path.join(publicDir, "poster.jpg"));
    console.log(`published ${item.topicSlug} -> ${item.file_url_override}`);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
