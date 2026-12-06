"use server";

import { execFile } from "node:child_process";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createClipProject, deleteClipProject as removeProject, deleteClip as removeClip, getClipProject, insertClip, listClips, openClipFolder,
  setClipStyle as saveClipStyle, setClipWriter as saveClipWriter, updateClip as editClip,
} from "@/lib/clipping/projects";
import { CLIP_ENGINE_MISSING, beginStage, clipEngine, enginePython, runClipJob } from "@/lib/clipping/engine";
import { assertWriter, writerChoices as loadWriterChoices, WRITER_PICK } from "@/lib/writer";
import { CLIP_LAYOUTS, CLIP_PLATFORMS, CLIP_STAGES, videoIdOf, youTubeThumb, type ClipStage } from "@/lib/clipping/shared";
import { clipStyleOf } from "@/lib/clipping/text";
import { CAPTION_ANIMS, CAPTION_FONTS, CAPTION_PRESETS } from "@/lib/edit";
import { db } from "@/lib/db";
import { clipProjects } from "@/lib/db/schema";

// Server actions of Clipping (/clipping). Every input is validated here: the forms are a convenience, not the guard.

const Id = z.number().int().positive();
const isYouTubeLink = (u: string) => videoIdOf(u) !== null;
const Px = z.number().min(0).max(20000);
const Frac = z.number().min(0).max(1);
const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** A text look as the Studio editor defines it (lib/edit.ts CaptionStyle). */
const Look = z.object({
  preset: z.enum(CAPTION_PRESETS.map((x) => x.id)),
  x: Frac,
  y: Frac,
  size: z.number().min(0.01).max(0.5),
  upper: z.boolean(),
  anim: z.enum(CAPTION_ANIMS.map((x) => x.id)),
  karaoke: z.boolean(),
  accent: Hex,
  font: z.enum(CAPTION_FONTS.map((x) => x.id)),
  color: Hex.nullable().optional(),
  box: Hex.nullable().optional(),
  out: z.boolean(),
  light: z.boolean().optional(),
  spacing: z.number().min(-0.2).max(0.5).nullable().optional(),
  stroke: z.number().min(0).max(0.5).nullable().optional(),
  shadow: z.number().min(0).max(1).nullable().optional(),
  lineHeight: z.number().min(0.5).max(2.5).nullable().optional(),
});
const Text = z.object({ on: z.boolean(), look: z.string().trim().max(40), style: Look });

const Style = z.object({
  layout: z.enum(CLIP_LAYOUTS.map((x) => x.id)),
  focus: z.number().min(0).max(100),
  resolution: z.union([z.literal(1080), z.literal(720)]),
  title: Text.extend({ sec: z.number().min(0.5).max(30) }),
  subtitle: Text.extend({ words: z.number().int().min(1).max(8) }),
});

/** One still of a clip's text, as the page drew it. */
const Still = z.object({
  start: Px,
  end: Px,
  x: Px,
  y: Px,
  w: z.number().min(1).max(1080),
  h: z.number().min(1).max(1920),
  anim: z.enum(CAPTION_ANIMS.map((x) => x.id)),
  out: z.boolean().optional(),
  png: z.string().max(6_000_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/),
});

const Options = z
  .object({
    platforms: z.array(z.enum(CLIP_PLATFORMS)).min(1, "Pilih minimal satu platform"),
    maxClips: z.number().int().min(1).max(20),
    minSec: z.number().int().min(5).max(300),
    maxSec: z.number().int().min(6).max(600),
    language: z.enum(["auto", "id"]),
    writer: z.string().regex(WRITER_PICK).optional(),
    style: Style.optional(),
  })
  .refine((o) => o.maxSec > o.minSec, "Durasi maksimal harus lebih besar dari minimal");

const NewProject = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(120, "Judul maksimal 120 karakter"),
  source: z.union([
    z.object({ kind: z.literal("file"), path: z.string().min(1, "Pilih file video dulu").max(1000) }),
    z.object({ kind: z.literal("url"), url: z.string().trim().max(500, "Link terlalu panjang").regex(/^https:\/\//, "Link harus diawali https://").refine(isYouTubeLink, "Masukkan link video YouTube (youtube.com atau youtu.be)") }),
  ]),
  options: Options,
});

const Range = z.object({ start: z.number().min(0), end: z.number().positive() });

const ClipPatch = z.object({
  start: Range.shape.start.optional(),
  end: Range.shape.end.optional(),
  title: z.string().trim().max(200, "Judul maksimal 200 karakter"),
  hook: z.string().trim().max(120, "Hook maksimal 120 karakter"),
  coverTitle: z.string().trim().max(120, "Judul cover maksimal 120 karakter"),
  caption: z.string().trim().max(2000, "Caption maksimal 2000 karakter"),
  tags: z.array(z.string().trim().min(1).max(100)).max(20, "Maksimal 20 tag"),
});

/** The parsed data, or an error in the words of the form (its first problem). */
function parse<T extends z.ZodType>(schema: T, data: unknown) {
  const r = schema.safeParse(data);
  if (!r.success) throw new Error(r.error.issues[0]?.message ?? "Data tidak valid.");
  return r.data;
}

const refresh = (projectId?: number) => {
  revalidatePath("/clipping");
  // rendered clips are also offered in the gallery and the upload calendar
  revalidatePath("/galeri-video");
  revalidatePath("/jadwal");
  if (projectId) revalidatePath(`/clipping/${projectId}`);
};

/** Something in the project changed: it moves to the top of the list. */
async function touch(projectId: number) {
  await db.update(clipProjects).set({ updatedAt: new Date() }).where(eq(clipProjects.id, projectId));
  refresh(projectId);
}

export async function createClip(input: unknown) {
  const id = await createClipProject(parse(NewProject, input));
  refresh();
  return { id };
}

export async function deleteClipProject(id: number) {
  await removeProject(parse(Id, id));
  refresh();
}

export async function openFolder(id: number) {
  await openClipFolder(parse(Id, id));
}

const youTubeLink = z.string().trim().min(10, "Tempel link video YouTube dulu").max(500, "Link terlalu panjang");
const videoUrl = (input: string) => {
  const id = videoIdOf(youTubeLink.parse(input));
  if (!id) throw new Error("Link YouTube tidak dikenali. Pakai link ke satu video, bukan playlist atau channel.");
  return `https://www.youtube.com/watch?v=${id}`;
};

/** Title and channel of a YouTube link (YouTube's public oEmbed; no account, no key). */
export async function linkPreview(input: string): Promise<{ title: string; channel: string; thumb: string }> {
  const watch = videoUrl(input);
  const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watch)}&format=json`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res?.ok) throw new Error("Video ini tidak bisa dibuka. Mungkin privat, dibatasi usia, atau linknya salah.");
  const j = (await res.json()) as { title?: string; author_name?: string };
  return { title: j.title?.trim() || "Video YouTube", channel: j.author_name?.trim() || "", thumb: youTubeThumb(watch) ?? "" };
}

export type LinkDetails = { duration: number | null; views: number | null; uploadedAt: string | null; language: string | null; description: string };

/** More about the same video, through the engine when it is there (null when it is not). */
export async function linkDetails(input: string): Promise<LinkDetails | null> {
  const py = await enginePython();
  if (!py) return null;
  return new Promise((resolve) =>
    execFile(py, ["-m", "yt_dlp", "--no-warnings", "--skip-download", "--dump-json", videoUrl(input)], { windowsHide: true, timeout: 30_000, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
      try {
        const j = JSON.parse(out.trim().split("\n").at(-1) ?? "") as Record<string, unknown>;
        const date = String(j.upload_date ?? "");
        resolve({
          duration: Number(j.duration) || null,
          views: Number(j.view_count) || null,
          uploadedAt: /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : null,
          language: /^[a-z]{2}(-[A-Za-z]+)?$/.test(String(j.language)) ? String(j.language).slice(0, 2) : null,
          description: String(j.description ?? "").replace(/\s*\n\s*/g, " ").slice(0, 240),
        });
      } catch {
        resolve(null);
      }
    }),
  );
}

export async function addClip(input: unknown) {
  const d = parse(Range.extend({ projectId: Id }), input);
  await touch(await insertClip(d.projectId, d.start, d.end));
}

export async function updateClip(id: number, patch: unknown) {
  const d = parse(ClipPatch, patch);
  await touch(await editClip(parse(Id, id), d));
}

export async function setClipSelected(id: number, selected: boolean) {
  await touch(await editClip(parse(Id, id), { selected: parse(z.boolean(), selected) }));
}

export async function deleteClip(id: number) {
  await touch(await removeClip(parse(Id, id)));
}

/** The writers this PC can use now, for the project's model picker. `fresh` asks the API provider for its models again. */
export async function writerChoices(fresh: boolean) {
  return loadWriterChoices(fresh === true);
}

export async function setClipWriter(id: number, writer: unknown) {
  const pid = parse(Id, id);
  await saveClipWriter(pid, parse(z.string().regex(WRITER_PICK, "Pilihan model tidak dikenal."), writer));
  refresh(pid);
}

export async function setClipStyle(id: number, style: unknown) {
  const pid = parse(Id, id);
  await saveClipStyle(pid, parse(Style, style));
  refresh(pid);
}

/** The page has drawn a clip's text (the hook card and captions); keep it for the render. */
export async function saveClipText(id: number, clipId: number, overlays: unknown) {
  const [pid, cid] = [parse(Id, id), parse(Id, clipId)];
  const list = parse(z.array(Still).max(1500), overlays);
  const p = await getClipProject(pid);
  if (p.status === "running") throw new Error("Tunggu proses yang berjalan selesai dulu.");
  if (!(await listClips(pid)).some((c) => c.id === cid)) throw new Error("Clip tidak ditemukan.");
  const { saveClipText: save } = await import("@/lib/clipping/burn");
  await save(p.folder, cid, list);
}

/** Start transcript, AI pick or render in the background. What can be refused is refused here, so the user hears it now. */
export async function startStage(id: number, stage: ClipStage) {
  const pid = parse(Id, id);
  if (!CLIP_STAGES.includes(stage)) throw new Error("Tahap tidak dikenal.");
  const p = await getClipProject(pid);
  if (p.status === "running") throw new Error("Proyek sedang diproses. Tunggu selesai, atau batalkan dulu.");
  const engine = await clipEngine();
  if (engine.state !== "ready") throw new Error(CLIP_ENGINE_MISSING);
  if (stage !== "transkrip" && !p.engineId) throw new Error("Buat transkripnya dulu.");
  const clips = stage === "render" ? await listClips(pid) : [];
  if (stage === "render" && !clips.some((c) => c.selected && c.status !== "done")) throw new Error("Tidak ada clip terpilih untuk dirender.");
  if (stage === "render") {
    // the text is drawn by the page and kept on disk before the render starts (the job must not need the page)
    const style = clipStyleOf(p.options);
    if (style.title.on || style.subtitle.on) {
      const { readClipText } = await import("@/lib/clipping/burn");
      for (const c of clips) if (c.selected && c.status !== "done" && !(await readClipText(p.folder, c.id))) throw new Error("Teks clip belum digambar. Muat ulang halaman ini, lalu klik Render lagi.");
    }
  }
  if (stage === "pilih") await assertWriter(p.options.writer ?? "default"); // refuse a model that is not connected now, before the job starts
  await beginStage(pid, stage);
  void (async () => {
    const { beginJob, inJob } = await import("@/lib/jobs");
    const run =
      stage === "transkrip"
        ? (await import("@/lib/clipping/ingest")).transcribeProject
        : stage === "pilih"
          ? (await import("@/lib/clipping/plan")).planProject
          : (await import("@/lib/clipping/render")).renderProject;
    beginJob(pid);
    await inJob(pid, () => runClipJob(pid, () => run(pid)));
  })().catch((e) => console.error("[clipping] could not start:", e));
  refresh(pid);
}

/** Stop what the project is doing; what was already made stays. */
export async function cancelStage(id: number) {
  const pid = parse(Id, id);
  const { cancelJob } = await import("@/lib/jobs");
  cancelJob(pid);
  refresh(pid);
}
