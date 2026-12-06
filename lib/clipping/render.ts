import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { clips, type ClipProject } from "@/lib/db/schema";
import { probeMedia, resolveMedia, scaleVideo, toRel } from "@/lib/media";
import type { ClipStyle } from "@/lib/clipping/shared";
import { clipStyleOf } from "@/lib/clipping/text";
import { EngineFailure, clipDataDir, engineFile, runClipPython, setClipProgress } from "@/lib/clipping/engine";
import { getClipProject, listClips, settleClipProject } from "@/lib/clipping/projects";
import { burnClipText } from "@/lib/clipping/burn";

// Render: every selected candidate is cut out of the source into a 9:16 picture with a cover, in the project's
// layout. That cut is the engine's (called through its Python, which takes the layout and focus options that its
// command line does not). The text on top — the hook card and the captions — is the app's own: stills drawn in the
// page (lib/clipping/text.ts), kept in the project folder and burned in here. Each result is linked into the
// project folder, so it survives the engine's own cleanup.

type Job = { id: string; title: string; start: number; end: number; cover_title?: string };
type Out = { outputs?: { clip_id: string; video_path?: string | null; cover_path?: string | null }[] };

// argv: the engine's data folder, then one JSON: { project_id, platform, covers, style: { layout, focus }, clips }
const RENDER = `
import json, os, sys, traceback, uuid
os.environ["AUTOCLIP_DATA_DIR"] = sys.argv[1]
req = json.loads(sys.argv[2])
from backend.services.studio import render as studio_render, store
from backend.services.studio.models import Draft, Scene
from backend.services.zero_key_pipeline import _render_local_cover, _resolve_project_video

def main():
    pid, st, platform = req["project_id"], req["style"], req["platform"]
    video = _resolve_project_video(pid)
    out_dir = store.directory(pid) / "output" / "studio"
    outputs = []
    for i, c in enumerate(req["clips"], 1):
        print("TRK %d/%d" % (i, len(req["clips"])), file=sys.stderr, flush=True)
        job = "trk_%s_%s" % (c["id"], uuid.uuid4().hex[:8])
        draft = Draft(
            id="draft_" + c["id"], title=c["title"], hook="",
            scenes=[Scene(id=c["id"] + "_s1", label=c["title"][:120], start=c["start"], end=c["end"])],
            language="source", aspect="portrait", layout=st["layout"], crop_x=st["focus"] / 100,
            subtitles=False, original_audio=True,
        )
        studio_render.render_draft(pid, video, draft, job, lambda _p, _m="": None, brand_outro=False, html_template=None, safe_area=platform)
        mp4 = out_dir / (job + ".mp4")
        cover = _render_local_cover(video, c["start"] + (c["end"] - c["start"]) * 0.35, c.get("cover_title") or c["title"], platform, out_dir / (job + "_cover.jpg")) if req["covers"] else None
        outputs.append({"clip_id": c["id"], "video_path": str(mp4) if mp4.is_file() else None, "cover_path": str(cover) if cover else None})
    print(json.dumps({"ok": True, "outputs": outputs}))

try:
    main()
except Exception as e:
    traceback.print_exc()
    print(json.dumps({"ok": False, "error": ("%s: %s" % (type(e).__name__, e))[:300]}))
    sys.exit(1)
`;

/** Cut the clips out of the source (the picture only) and make their covers. */
const cut = (p: ClipProject, list: Job[], style: ClipStyle, onStep?: (n: number, total: number) => void) =>
  runClipPython<Out>(
    p.id,
    RENDER,
    [clipDataDir(), JSON.stringify({ project_id: p.engineId, platform: p.options.platforms[0], covers: true, style: { layout: style.layout, focus: style.focus }, clips: list })],
    (line) => {
      const m = /^(\d+)\/(\d+)$/.exec(line);
      if (m) onStep?.(Number(m[1]), Number(m[2]));
    },
  );

/** Put a file into the project folder under its own name. */
async function keep(file: string, dest: string) {
  await fs.rm(dest, { force: true });
  await fs.link(file, dest).catch(() => fs.copyFile(file, dest)); // another drive: copy
  return toRel(dest);
}

export async function renderProject(id: number) {
  const p = await getClipProject(id);
  if (!p.engineId) throw new Error("Buat transkripnya dulu.");
  const todo = (await listClips(id)).filter((c) => c.selected && c.status !== "done");
  if (!todo.length) throw new Error("Semua clip terpilih sudah dirender.");
  const style = clipStyleOf(p.options);
  const dir = resolveMedia(p.folder);
  const frame = { width: style.resolution, height: (style.resolution * 16) / 9 }; // the clips come out at it, text included

  let r: Out;
  try {
    await setClipProgress(id, `Memotong ${todo.length} clip…`);
    r = await cut(
      p,
      todo.map((c) => ({ id: String(c.id), title: c.title, start: c.start, end: c.end, cover_title: c.coverTitle || c.title })),
      style,
      (n, total) => void setClipProgress(id, `Memotong clip ${n} dari ${total}…`).catch(() => {}),
    );
  } catch (e) {
    if (!(e instanceof EngineFailure)) throw e;
    console.warn(`[clipping] render of project #${id} failed: ${e.detail}`);
    throw new Error("Clip gagal dirender. Coba lagi.");
  }
  if (!r.outputs?.length) throw new Error("Clip gagal dirender. Coba lagi.");

  // the text is burned into a few clips at a time: one burn alone keeps roughly real time, and they do not wait on each other
  const jobs = r.outputs.flatMap((o) => {
    const c = todo.find((x) => String(x.id) === o.clip_id);
    return c ? [{ c, o }] : [];
  });
  let finished = 0;
  const finish = async ({ c, o }: (typeof jobs)[number]) => {
    const out = path.join(dir, `clip-${c.id}.mp4`);
    let video: string | null = null;
    if (o.video_path) {
      const picture = path.join(dir, `clip-${c.id}.picture.mp4`);
      try {
        await keep(engineFile(o.video_path), picture); // the cut as it came out of the engine
        if (!(await burnClipText(picture, out, p.folder, c.id, frame))) {
          if (style.resolution === 720) await scaleVideo(picture, out, 720, 1280); // no text kept for this clip
          else await keep(picture, out);
        }
        // a clip is 9:16; anything else is not a clip (seen with a layout meant for landscape videos)
        const shape = await probeMedia(out);
        if (shape.height > shape.width) video = toRel(out);
        else console.warn(`[clipping] clip #${c.id} came out ${shape.width}×${shape.height}, not 9:16`);
      } catch (e) {
        console.warn(`[clipping] clip #${c.id} could not be finished:`, e instanceof Error ? e.message : e);
      } finally {
        await fs.rm(picture, { force: true }).catch(() => {});
      }
    }
    if (!video) await fs.rm(out, { force: true }).catch(() => {});
    await db
      .update(clips)
      .set({
        status: video ? "done" : "failed",
        video,
        cover: video && o.cover_path ? await keep(engineFile(o.cover_path), path.join(dir, `clip-${c.id}.jpg`)).catch(() => null) : null,
        error: video ? null : "Render clip ini gagal.",
      })
      .where(eq(clips.id, c.id));
    finished++;
    await setClipProgress(id, `Menulis teks clip ${finished} dari ${jobs.length}…`).catch(() => {});
  };
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
    while (next < jobs.length) await finish(jobs[next++]);
  }));
  await settleClipProject(id);
}
