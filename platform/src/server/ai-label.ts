import "server-only";

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rename, stat, unlink } from "node:fs/promises";

import { aiLabelArgs } from "@/lib/ai-label";

import { resolveKey } from "./storage";

const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const TIMEOUT_MS = 4 * 60_000;
const FONTS = [
  process.env.AI_LABEL_FONT,
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "C:/Windows/Fonts/arialbd.ttf",
  "C:/Windows/Fonts/arial.ttf",
];

function fontFile(): string | null {
  return FONTS.find((f): f is string => Boolean(f && existsSync(f))) ?? null;
}

/**
 * Burns the "Made with AI" label into a stored video and writes the AI metadata,
 * replacing the file in place. Returns the new size, or null when labelling failed
 * (the video is then kept as it was and the failure is logged for the admin).
 */
export async function labelStoredVideo(key: string): Promise<number | null> {
  const source = resolveKey(key);
  const labelled = `${source}.label.mp4`;
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(FFMPEG, aiLabelArgs(source, labelled, fontFile()), { windowsHide: true });
      let err = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("ffmpeg took too long"));
      }, TIMEOUT_MS);
      child.stderr.on("data", (d: Buffer) => (err += d.toString()));
      child.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg exited ${code}: ${err.trim().slice(-400)}`));
      });
    });
    await rename(labelled, source);
    return (await stat(source)).size;
  } catch (e) {
    console.error("[ai-label] could not label", key, e instanceof Error ? e.message : e);
    await unlink(labelled).catch(() => undefined);
    return null;
  }
}
