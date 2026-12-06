import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { resolveMedia } from "@/lib/media";
import { captionStill, type CaptionOverlay } from "@/lib/editor";
import type { CaptionAnim } from "@/lib/edit";

// The text of a clip (hook card and captions) is drawn in the page by lib/clipping/text.ts, as one still per
// caption (per spoken word when highlighted). The page sends them before the render starts and they are kept in
// the project folder, so the job can burn them in on its own, page open or not. They are laid over the picture
// the way the Studio editor lays its captions over a video (lib/editor.ts captionStill): same entrance
// animations, same exit fade.

/** One kept still of a clip's text. */
export type TextStill = Omit<CaptionOverlay, "png" | "anim" | "out"> & { anim: CaptionAnim; out: boolean; file: string };

const dirOf = (folder: string, clipId: number) => path.join(resolveMedia(folder), "teks", String(clipId));
const DATA_URL = "data:image/png;base64,";
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A still as a PNG file's bytes, or an error when it is not one. */
function pngOf(data: string) {
  if (!data.startsWith(DATA_URL) || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.slice(DATA_URL.length))) throw new Error("Gambar teks clip tidak valid.");
  const buf = Buffer.from(data.slice(DATA_URL.length), "base64");
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error("Gambar teks clip tidak valid.");
  return buf;
}

/** Keep a clip's text (it replaces the previous one). Nothing is written unless every still is a picture. */
export async function saveClipText(folder: string, clipId: number, overlays: CaptionOverlay[]) {
  const dir = dirOf(folder, clipId);
  const pictures = overlays.map((o) => pngOf(o.png));
  const stills: TextStill[] = overlays.map((o, i) => ({ start: o.start, end: o.end, x: o.x, y: o.y, w: o.w, h: o.h, anim: o.anim ?? "none", out: !!o.out, file: `${i + 1}.png` }));
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  for (const [i, buf] of pictures.entries()) await fs.writeFile(path.join(dir, stills[i]!.file), buf);
  await fs.writeFile(path.join(dir, "manifest.json"), JSON.stringify(stills));
}

export async function readClipText(folder: string, clipId: number): Promise<TextStill[] | null> {
  try {
    const stills = JSON.parse(await fs.readFile(path.join(dirOf(folder, clipId), "manifest.json"), "utf8")) as TextStill[];
    return Array.isArray(stills) && stills.length ? stills : null;
  } catch {
    return null;
  }
}

/**
 * Burn a clip's kept text into its rendered picture → `dest`, at `size` (the frame the stills were drawn at: the
 * picture is brought to it first, which keeps the work small). The sound is copied as it is. Returns false when the
 * clip has no text kept.
 * A clip easily has a hundred stills: ffmpeg reads their filter from a file and runs inside their folder with
 * short names, so the command line stays short.
 */
export async function burnClipText(src: string, dest: string, folder: string, clipId: number, size: { width: number; height: number }) {
  const stills = await readClipText(folder, clipId);
  if (!stills) return false;
  const ffmpeg = (await import("ffmpeg-static")).default;
  if (!ffmpeg) throw new Error("ffmpeg tidak tersedia di perangkat ini.");
  const dir = dirOf(folder, clipId);
  const args = ["-y", "-i", src];
  let n = 1;
  const pngIn: number[] = [];
  for (const o of stills) {
    // an animated still only exists while it is shown (itsoffset = its start on the clip)
    if (o.anim !== "none" || o.out) args.push("-loop", "1", "-framerate", "30", "-t", (o.end - o.start).toFixed(2), "-itsoffset", o.start.toFixed(2));
    args.push("-i", o.file);
    pngIn.push(n++);
  }
  const f: string[] = [`[0:v]scale=${size.width}:${size.height}:flags=lanczos,setsar=1[pic]`];
  let v = "pic";
  stills.forEach((o, i) => {
    const s = captionStill(o, o.anim, size.height);
    if (!s.filter) f.push(`[${v}][${pngIn[i]}:v]overlay=${s.x}:${s.y}:enable='between(t,${o.start.toFixed(2)},${o.end.toFixed(2)})'[v${i}]`);
    else f.push(`[${pngIn[i]}:v]${s.filter}[c${i}]`, `[${v}][c${i}]overlay=x=${s.x}:y=${s.y}:eof_action=pass[v${i}]`);
    v = `v${i}`;
  });
  const script = path.join(dir, "filter.txt");
  await fs.writeFile(script, f.join(";"));
  const tmp = `${dest}.part.mp4`;
  try {
    await new Promise<void>((resolve, reject) =>
      execFile(ffmpeg, [...args, "-filter_complex_script", "filter.txt", "-map", `[${v}]`, "-map", "0:a?", "-c:a", "copy", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmp], { windowsHide: true, cwd: dir, maxBuffer: 16 * 1024 * 1024 }, (err, _o, stderr) =>
        err ? reject(new Error(String(stderr).trim().split("\n").at(-1)?.slice(-200))) : resolve(),
      ),
    );
    await fs.rename(tmp, dest);
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
  return true;
}
