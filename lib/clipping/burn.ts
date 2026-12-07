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
// animations, same exit fade. The picture under it is cut in the same pass (renderClipVideo).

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
 * How one clip is put together: its picture parts and its sound parts in the source (they differ at a J- or L-cut),
 * how the picture is laid in its frame (lib/clipping/shared.ts pictureBox, at the frame's size), and the B-roll laid
 * over it (file = absolute path, null = the source itself).
 */
export type ClipCut = {
  video: { src: number; dur: number }[];
  audio: { src: number; dur: number }[];
  dur: number;
  sound: boolean; // the source has a sound track
  source: { w: number; h: number };
  box: { x: number; y: number; w: number; h: number };
  blur: boolean;
  volume: number;
  bar?: { color: string; y: number; h: number } | null;
  broll: { file: string | null; image: boolean; from: number; at: number; dur: number; zoom: number }[];
};

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const t3 = (n: number) => Math.max(0, n).toFixed(3);

/**
 * One clip in one ffmpeg pass: its parts of the source joined (picture and sound each on their own, so a J/L-cut is
 * just a different place to switch the sound), the picture laid in a `size` frame the way the editor shows it (black
 * or a blurred, dimmed backdrop; moved and zoomed), the B-roll over it, then the progress bar and the clip's text.
 * Every part is its own input with a fast seek, so a clip from the end of a long video does not decode all of it.
 * A clip easily has a hundred stills: ffmpeg reads its filter from a file and runs inside the stills' folder with
 * short names, so the command line stays short.
 */
export async function renderClipVideo(src: string, dest: string, folder: string, clipId: number, size: { width: number; height: number }, cut: ClipCut) {
  const ffmpeg = (await import("ffmpeg-static")).default;
  if (!ffmpeg) throw new Error("ffmpeg tidak tersedia di perangkat ini.");
  const stills = (await readClipText(folder, clipId)) ?? [];
  const dir = dirOf(folder, clipId);
  await fs.mkdir(dir, { recursive: true });
  const { width: W, height: H } = size;
  const args = ["-y"];
  let n = 0;
  const input = (...a: string[]) => (args.push(...a), n++);
  const vIn = cut.video.map((p) => input("-ss", t3(p.src), "-t", t3(p.dur), "-i", src));
  const aIn = cut.sound ? cut.audio.map((p) => input("-ss", t3(p.src), "-t", t3(p.dur), "-i", src)) : [];
  const bIn = cut.broll.map((b) =>
    b.image
      ? input("-loop", "1", "-framerate", "30", "-t", t3(b.dur), "-itsoffset", t3(b.at), "-i", b.file!)
      : input("-ss", t3(b.from), "-t", t3(b.dur), "-i", b.file ?? src), // its place on the clip is set in the filter (itsoffset does not move a seeked input)
  );
  const pngIn = stills.map((o) => {
    // an animated still only exists while it is shown (itsoffset = its start on the clip)
    const timed = o.anim !== "none" || o.out ? ["-loop", "1", "-framerate", "30", "-t", (o.end - o.start).toFixed(2), "-itsoffset", o.start.toFixed(2)] : [];
    return input(...timed, "-i", o.file);
  });

  const f: string[] = [];
  // the picture parts one after another
  vIn.forEach((i, k) => f.push(`[${i}:v]setpts=PTS-STARTPTS,setsar=1[pv${k}]`));
  f.push(vIn.length > 1 ? `${vIn.map((_, k) => `[pv${k}]`).join("")}concat=n=${vIn.length}:v=1:a=0[raw]` : "[pv0]null[raw]");
  // only the part of the picture inside the frame is cut out of the source and scaled (a zoomed picture is mostly outside)
  const b = cut.box, k = b.w / cut.source.w;
  const vis = { x0: Math.max(0, -b.x), y0: Math.max(0, -b.y), x1: Math.min(b.w, W - b.x), y1: Math.min(b.h, H - b.y) };
  const area = { x: Math.floor(vis.x0 / k), y: Math.floor(vis.y0 / k), w: even((vis.x1 - vis.x0) / k), h: even((vis.y1 - vis.y0) / k) };
  const seen = vis.x1 - vis.x0 >= 2 && vis.y1 - vis.y0 >= 2;
  f.push(
    "[raw]split=2[s1][s2]",
    cut.blur
      ? `[s1]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=20:2,colorchannelmixer=rr=0.35:gg=0.35:bb=0.35,setsar=1[bg]`
      : `[s1]scale=${W}:${H},setsar=1,drawbox=c=black:t=fill[bg]`,
    seen
      ? `[s2]crop=${Math.min(area.w, cut.source.w - area.x)}:${Math.min(area.h, cut.source.h - area.y)}:${area.x}:${area.y},scale=${even(vis.x1 - vis.x0)}:${even(vis.y1 - vis.y0)}:flags=lanczos,setsar=1[fg]`
      : "[s2]scale=2:2[fg]",
    seen ? `[bg][fg]overlay=${Math.round(Math.max(0, b.x))}:${Math.round(Math.max(0, b.y))}[pic]` : "[bg][fg]overlay=-10:-10[pic]",
  );
  let v = "pic";
  // B-roll: filling the frame (zoomed from its centre), only while it is on
  cut.broll.forEach((r, i) => {
    const zw = even(W * r.zoom), zh = even(H * r.zoom);
    f.push(
      `[${bIn[i]}:v]${r.image ? "" : `setpts=PTS-STARTPTS+${r.at.toFixed(3)}/TB,`}scale=${zw}:${zh}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1[br${i}]`,
      `[${v}][br${i}]overlay=0:0:eof_action=pass:enable='between(t,${r.at.toFixed(2)},${(r.at + r.dur).toFixed(2)})'[vb${i}]`,
    );
    v = `vb${i}`;
  });
  if (cut.bar) {
    // the progress bar: a strip of its colour that slides in from the left as the clip plays
    f.push(`color=c=0x${cut.bar.color.slice(1)}:s=${W}x${cut.bar.h}:r=30:d=${t3(cut.dur)}[barc]`, `[${v}][barc]overlay=x='-${W}+${W}*t/${t3(cut.dur)}':y=${cut.bar.y}:eof_action=pass[pbar]`);
    v = "pbar";
  }
  stills.forEach((o, i) => {
    const s = captionStill(o, o.anim, H);
    if (!s.filter) f.push(`[${v}][${pngIn[i]}:v]overlay=${s.x}:${s.y}:enable='between(t,${o.start.toFixed(2)},${o.end.toFixed(2)})'[v${i}]`);
    else f.push(`[${pngIn[i]}:v]${s.filter}[c${i}]`, `[${v}][c${i}]overlay=x=${s.x}:y=${s.y}:eof_action=pass[v${i}]`);
    v = `v${i}`;
  });
  // the sound parts one after another (a J/L-cut switches them earlier or later than the picture)
  let a: string | null = null;
  if (aIn.length) {
    aIn.forEach((i, k) => f.push(`[${i}:a]asetpts=PTS-STARTPTS[pa${k}]`));
    f.push(`${aIn.map((_, k) => `[pa${k}]`).join("")}concat=n=${aIn.length}:v=0:a=1${cut.volume === 1 ? "" : `,volume=${cut.volume.toFixed(2)}`}[aout]`);
    a = "aout";
  }
  await fs.writeFile(path.join(dir, "filter.txt"), f.join(";"));
  const tmp = `${dest}.part.mp4`;
  try {
    await new Promise<void>((resolve, reject) =>
      execFile(
        ffmpeg,
        [...args, "-filter_complex_script", "filter.txt", "-map", `[${v}]`, ...(a ? ["-map", `[${a}]`, "-c:a", "aac", "-b:a", "160k"] : []), "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-t", t3(cut.dur), tmp],
        { windowsHide: true, cwd: dir, maxBuffer: 16 * 1024 * 1024 },
        (err, _o, stderr) => (err ? reject(new Error(String(stderr).trim().split("\n").at(-1)?.slice(-200))) : resolve()),
      ),
    );
    await fs.rename(tmp, dest);
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/** A frame of a rendered clip as its cover. */
export async function clipCover(video: string, dest: string, at: number) {
  const ffmpeg = (await import("ffmpeg-static")).default;
  if (!ffmpeg) throw new Error("ffmpeg tidak tersedia di perangkat ini.");
  await new Promise<void>((resolve, reject) =>
    execFile(ffmpeg, ["-y", "-ss", at.toFixed(2), "-i", video, "-frames:v", "1", "-q:v", "3", dest], { windowsHide: true }, (err, _o, stderr) => (err ? reject(new Error(String(stderr).slice(-200))) : resolve())),
  );
}
