import "server-only";
import path from "node:path";
import fs from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { clips } from "@/lib/db/schema";
import { probeMedia, resolveMedia, toRel } from "@/lib/media";
import { barBox, clipTimeline, pictureBox } from "@/lib/clipping/shared";
import { clipStyleFor } from "@/lib/clipping/text";
import { setClipProgress } from "@/lib/clipping/engine";
import { getClipProject, listClips, settleClipProject } from "@/lib/clipping/projects";
import { clipCover, renderClipVideo } from "@/lib/clipping/burn";
import { throwIfCancelled } from "@/lib/jobs";

// Render: every selected candidate is cut out of the source into a 9:16 clip by the app's own ffmpeg, in one pass:
// the picture laid in the frame the way the clip editor shows it (layout, moved, zoomed; lib/clipping/shared.ts
// pictureBox is the one geometry for both), the text drawn by the page (lib/clipping/text.ts) burned on top, and a
// cover taken from the result. Each clip uses its own style when the editor gave it one, else the project's.

export async function renderProject(id: number) {
  const p = await getClipProject(id);
  if (!p.engineId) throw new Error("Buat transkripnya dulu.");
  const todo = (await listClips(id)).filter((c) => c.selected && c.status !== "done");
  if (!todo.length) throw new Error("Semua clip terpilih sudah dirender.");
  const dir = resolveMedia(p.folder);
  const source = await probeMedia(p.source);
  if (!source.width || !source.height) throw new Error("Video sumber tidak bisa dibaca. Buat ulang transkripnya.");
  const src = resolveMedia(p.source);

  let finished = 0;
  const one = async (c: (typeof todo)[number]) => {
    throwIfCancelled();
    const style = clipStyleFor(p.options, c);
    const frame = { width: style.resolution, height: (style.resolution * 16) / 9 };
    const out = path.join(dir, `clip-${c.id}.mp4`);
    const cover = path.join(dir, `clip-${c.id}.jpg`);
    let error: string | null = null;
    try {
      const tl = clipTimeline(c);
      const broll = [];
      for (const r of c.edit?.broll ?? []) {
        const file = r.file ? resolveMedia(r.file) : null;
        if (file && !(await fs.stat(file).then((st) => st.isFile(), () => false))) {
          console.warn(`[clipping] clip #${c.id}: B-roll file ${r.file} is gone, left out`);
          continue;
        }
        const at = Math.max(0, Math.min(r.at, tl.length - 0.1));
        broll.push({ file, image: r.image, from: r.from, at, dur: Math.max(0.1, Math.min(r.dur, tl.length - at)), zoom: r.zoom });
      }
      await renderClipVideo(src, out, p.folder, c.id, frame, {
        video: tl.video,
        audio: tl.audio.filter((a) => a.dur > 0.01),
        dur: tl.length,
        sound: source.hasAudio,
        broll,
        source: { w: source.width, h: source.height },
        box: pictureBox(source.width, source.height, frame.width, frame.height, style),
        blur: style.layout === "blur",
        volume: style.volume ?? 1,
        bar: style.bar?.on ? (({ y, h }) => ({ color: style.bar!.color, y, h }))(barBox(style.bar, frame.width, frame.height, 0, 1)) : null,
      });
      await clipCover(out, cover, tl.length * 0.35).catch(() => {});
    } catch (e) {
      error = "Render clip ini gagal.";
      console.warn(`[clipping] clip #${c.id} could not be rendered:`, e instanceof Error ? e.message : e);
      await fs.rm(out, { force: true }).catch(() => {});
    }
    const hasCover = !error && (await fs.stat(cover).then(() => true, () => false));
    await db
      .update(clips)
      .set({ status: error ? "failed" : "done", video: error ? null : toRel(out), cover: hasCover ? toRel(cover) : null, error })
      .where(eq(clips.id, c.id));
    finished++;
    await setClipProgress(id, `Merender clip ${finished} dari ${todo.length}…`).catch(() => {});
  };

  await setClipProgress(id, `Merender ${todo.length} clip…`);
  // a few clips at a time: one ffmpeg alone does not use the whole processor
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
    while (next < todo.length) await one(todo[next++]);
  }));
  await settleClipProject(id);
}
