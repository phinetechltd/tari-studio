import "server-only";

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * Turns phone formats into the ones every generation service takes (MP4 video, WAV audio),
 * with ffmpeg (FFMPEG_PATH, or ffmpeg on the PATH). Audio is cut to its first `maxSeconds`
 * so a whole song can be attached as a soundtrack.
 */

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";

export class ConvertError extends Error {}

function run(args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let err = "";
    child.stderr.on("data", (d) => (err = (err + String(d)).slice(-2000)));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new ConvertError("Converting the file took too long."));
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ConvertError(`The converter is not available on this server (${e.message}).`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new ConvertError(`The file could not be converted (${err.trim().split("\n").pop() ?? code}).`));
    });
  });
}

async function convert(bytes: Uint8Array, inExt: string, outExt: string, attempts: string[][], timeoutMs = 120_000): Promise<Buffer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "tari-convert-"));
  try {
    const input = path.join(dir, `in${inExt}`);
    const output = path.join(dir, `out${outExt}`);
    await writeFile(input, bytes);
    let last: unknown;
    for (const middle of attempts) {
      try {
        await run(["-hide_banner", "-loglevel", "error", "-y", "-i", input, ...middle, output], timeoutMs);
        return await readFile(output);
      } catch (e) {
        last = e;
      }
    }
    throw last instanceof Error ? last : new ConvertError("The file could not be converted.");
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** A MOV or WebM clip as MP4: repackaged when its streams allow, otherwise re-encoded (H.264 + AAC). */
export function toMp4(bytes: Uint8Array, mimeType: string): Promise<Buffer> {
  const ext = mimeType === "video/webm" ? ".webm" : ".mov";
  return convert(bytes, ext, ".mp4", [
    ["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart"],
    ["-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart"],
  ]);
}

/** Any common audio file as 44.1 kHz stereo WAV, keeping at most its first `maxSeconds`. */
export function toWav(bytes: Uint8Array, mimeType: string, maxSeconds: number): Promise<Buffer> {
  const ext = mimeType.includes("mpeg") || mimeType.includes("mp3") ? ".mp3" : mimeType.includes("ogg") ? ".ogg" : mimeType.includes("aac") ? ".aac" : mimeType.includes("wav") || mimeType.includes("wave") ? ".wav" : ".m4a";
  return convert(bytes, ext, ".wav", [["-vn", "-t", String(maxSeconds), "-ac", "2", "-ar", "44100", "-c:a", "pcm_s16le"]]);
}
