import "server-only";

import { spawn } from "node:child_process";
import { open, stat } from "node:fs/promises";

import sharp from "sharp";

import { resolveKey } from "./storage";

const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

/** What the first bytes of a file say it is. Pure, so it can be tested. */
export function sniffMedia(head: Buffer): "png" | "jpg" | "webp" | "gif" | "mp4" | "webm" | null {
  if (head.length >= 4 && head.readUInt32BE(0) === 0x89504e47) return "png";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (head.length >= 12 && head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (head.length >= 4 && head.toString("latin1", 0, 4) === "GIF8") return "gif";
  if (head.length >= 8 && head.toString("latin1", 4, 8) === "ftyp") return "mp4";
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return "webm";
  return null;
}

const IMAGE_KINDS = new Set(["png", "jpg", "webp", "gif"]);
const VIDEO_KINDS = new Set(["mp4", "webm"]);

/** Seconds of video ffprobe reads, or null when ffprobe is not installed (the byte check then stands alone). */
function probeSeconds(file: string): Promise<number | null | "unreadable"> {
  return new Promise((resolve) => {
    let out = "";
    let settled = false;
    const done = (v: number | null | "unreadable") => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const p = spawn(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
    const timer = setTimeout(() => {
      p.kill();
      done(null);
    }, 20_000);
    p.stdout.on("data", (d) => (out += String(d)));
    p.on("error", () => {
      clearTimeout(timer);
      done(null);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      const s = Number(out.trim());
      done(code === 0 && Number.isFinite(s) && s > 0 ? s : "unreadable");
    });
  });
}

/**
 * Whether a stored file is a picture or video that opens: there, not empty, the right kind, and readable.
 * A file that fails this is never shown or sent to a model.
 */
export async function checkStoredMedia(key: string, mediaType: "IMAGE" | "VIDEO"): Promise<{ ok: true } | { ok: false; reason: string }> {
  let file: string;
  try {
    file = resolveKey(key);
    const st = await stat(file);
    if (st.size < 512) return { ok: false, reason: `file is only ${st.size} bytes` };
  } catch {
    return { ok: false, reason: "file is missing" };
  }
  const head = Buffer.alloc(16);
  const fh = await open(file, "r");
  try {
    await fh.read(head, 0, 16, 0);
  } finally {
    await fh.close();
  }
  const kind = sniffMedia(head);
  if (mediaType === "IMAGE") {
    if (!kind || !IMAGE_KINDS.has(kind)) return { ok: false, reason: `not a picture (${kind ?? "unknown bytes"})` };
    try {
      const m = await sharp(file).metadata();
      if (!m.width || !m.height) return { ok: false, reason: "picture has no size" };
      // Decoding the whole picture catches one cut off half way.
      await sharp(file).resize(8, 8).raw().toBuffer();
    } catch (e) {
      return { ok: false, reason: `picture does not open (${(e as Error).message.slice(0, 80)})` };
    }
    return { ok: true };
  }
  if (!kind || !VIDEO_KINDS.has(kind)) return { ok: false, reason: `not a video (${kind ?? "unknown bytes"})` };
  const seconds = await probeSeconds(file);
  if (seconds === "unreadable") return { ok: false, reason: "video does not play" };
  return { ok: true };
}
