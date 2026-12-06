import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { and, count, desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { clipProjects, clips, type Clip, type ClipProject } from "@/lib/db/schema";
import { MEDIA_DIR, extractFrames, openMediaFolder, probeMedia, removeMedia, resolveMedia, toRel } from "@/lib/media";
import { canPreview, SOURCE_EXTENSIONS, youTubeThumb, type ClipOptions, type ClipStyle } from "@/lib/clipping/shared";

// Clipping projects. Everything of a project lives in MEDIA_DIR/Clipping/<date> <title> (<id>)/: the source video
// (linked, not copied, when it is on the same drive), later its transcript and renders. The DB keeps text and
// MEDIA_DIR-relative paths, like the Studio projects.

export const CLIPPING_DIR = "Clipping";

export type ClipProjectRow = ClipProject & { clips: number; selected: number; done: number };

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "clip";

export async function getClipProject(id: number) {
  const p = await db.select().from(clipProjects).where(eq(clipProjects.id, id)).get();
  if (!p) throw new Error("Proyek clipping tidak ditemukan.");
  return p;
}

export const listClips = (projectId: number) => db.select().from(clips).where(eq(clips.projectId, projectId)).orderBy(clips.id);

export type RenderedClip = { id: number; projectId: number; projectTitle: string; title: string; hook: string; caption: string; video: string };

/** Clips with a rendered video, newest first: what Galeri and Kalender Upload offer. */
export async function renderedClips(): Promise<RenderedClip[]> {
  const rows = await db
    .select({ id: clips.id, projectId: clips.projectId, projectTitle: clipProjects.title, title: clips.title, hook: clips.hook, caption: clips.caption, video: clips.video })
    .from(clips)
    .innerJoin(clipProjects, eq(clipProjects.id, clips.projectId))
    .where(and(eq(clips.status, "done"), isNotNull(clips.video)))
    .orderBy(desc(clips.id))
    .limit(200);
  return rows.flatMap((c) => (c.video ? [{ ...c, video: c.video }] : []));
}

export async function getClip(id: number) {
  const c = await db.select().from(clips).where(eq(clips.id, id)).get();
  if (!c) throw new Error("Clip tidak ditemukan.");
  return c;
}

export async function listClipProjects(): Promise<ClipProjectRow[]> {
  const rows = await db.select().from(clipProjects).orderBy(desc(clipProjects.updatedAt)).limit(100);
  const all = await db.select({ projectId: clips.projectId, selected: clips.selected, status: clips.status }).from(clips);
  const counts = new Map<number, { clips: number; selected: number; done: number }>();
  for (const c of all) {
    const s = counts.get(c.projectId) ?? { clips: 0, selected: 0, done: 0 };
    s.clips++;
    if (c.selected) s.selected++;
    if (c.status === "done") s.done++;
    counts.set(c.projectId, s);
  }
  const none = { clips: 0, selected: 0, done: 0 };
  return rows.map((p) => ({ ...p, ...(counts.get(p.id) ?? none) }));
}

/**
 * A new project: the row first (its id goes into the folder name), then the folder. A local video is linked into
 * it; a link is only remembered, the engine downloads it later.
 */
export async function createClipProject(input: { title: string; source: { kind: "file"; path: string } | { kind: "url"; url: string }; options: ClipOptions }) {
  let file: string | null = null;
  if (input.source.kind === "file") {
    if (!path.isAbsolute(input.source.path)) throw new Error("Masukkan lokasi lengkap file video (mis. D:\\Video\\podcast.mp4).");
    file = path.resolve(input.source.path);
    const st = await fs.stat(file).catch(() => null);
    if (!st?.isFile()) throw new Error("File video tidak ditemukan. Periksa lokasinya.");
    if (!(SOURCE_EXTENSIONS as readonly string[]).includes(path.extname(file).toLowerCase())) throw new Error("Format video tidak didukung. Pakai MP4, WebM, MOV, MKV, atau AVI.");
  }
  const [{ id }] = await db
    .insert(clipProjects)
    .values({ title: input.title, source: input.source.kind === "url" ? input.source.url : "", folder: "", options: input.options })
    .returning({ id: clipProjects.id });
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());
  const abs = path.join(MEDIA_DIR, CLIPPING_DIR, `${day} ${slug(input.title)} (${id})`);
  const folder = toRel(abs);
  try {
    await fs.mkdir(abs, { recursive: true });
    let source = input.source.kind === "url" ? input.source.url : "";
    let duration: number | null = null;
    if (file) {
      const dest = path.join(abs, `source${path.extname(file).toLowerCase()}`);
      await fs.link(file, dest).catch(() => fs.copyFile(file, dest)); // another drive, or a disk without links: copy
      source = toRel(dest);
      duration = (await probeMedia(source).catch(() => null))?.seconds || null;
    }
    await db.update(clipProjects).set({ source, folder, duration }).where(eq(clipProjects.id, id));
    if (file) await makeClipThumb(id); // shows on the card from the first moment
  } catch (e) {
    // leave no half-made project behind
    await db.delete(clipProjects).where(eq(clipProjects.id, id)).catch(() => {});
    await fs.rm(abs, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  return id;
}

/** Which AI picks this project's clips (lib/writer.ts WRITER_PICK); "default" = whatever Pengaturan says. */
export async function setClipWriter(id: number, writer: string) {
  const p = await getClipProject(id);
  if (p.status === "running") throw new Error("Proyek sedang diproses. Tunggu selesai, atau batalkan dulu.");
  await db.update(clipProjects).set({ options: { ...p.options, writer: writer === "default" ? undefined : writer } }).where(eq(clipProjects.id, id));
}

/**
 * The style the project's clips are rendered in. Clips that were already rendered no longer match it, so they wait
 * for the next render like any changed clip.
 */
export async function setClipStyle(id: number, style: ClipStyle) {
  const p = await getClipProject(id);
  if (p.status === "running") throw new Error("Proyek sedang diproses. Tunggu selesai, atau batalkan dulu.");
  await db.update(clipProjects).set({ options: { ...p.options, style } }).where(eq(clipProjects.id, id));
  await db.update(clips).set({ status: "planned" }).where(and(eq(clips.projectId, id), eq(clips.status, "done")));
  await settleClipProject(id);
}

/** A clip is at least one second long and ends inside the source video (known once it is probed or downloaded). */
export async function assertClipRange(projectId: number, start: number, end: number) {
  if (!(end - start >= 1)) throw new Error("Clip minimal 1 detik: akhir harus setelah awal.");
  const p = await getClipProject(projectId);
  if (p.duration && end > p.duration + 0.5) throw new Error("Akhir clip melebihi durasi video.");
}

/** A new candidate at the end of the list: "Clip n" until it gets a real title. Returns the clip's project. */
export async function insertClip(
  projectId: number,
  start: number,
  end: number,
  extra: Partial<Pick<Clip, "title" | "hook" | "coverTitle" | "caption" | "tags" | "origin" | "score">> = {},
) {
  await assertClipRange(projectId, start, end);
  const [{ n }] = await db.select({ n: count() }).from(clips).where(eq(clips.projectId, projectId));
  await db.insert(clips).values({ projectId, start, end, title: `Clip ${n + 1}`, tags: [], ...extra });
  return projectId;
}

/** A changed clip is no longer the video that was rendered: it waits for the next render. */
export async function updateClip(id: number, patch: Partial<Pick<Clip, "start" | "end" | "title" | "hook" | "coverTitle" | "caption" | "tags" | "selected">>) {
  const c = await getClip(id);
  const start = patch.start ?? c.start;
  const end = patch.end ?? c.end;
  await assertClipRange(c.projectId, start, end);
  const stale = c.status === "done" && Object.keys(patch).some((k) => k !== "selected");
  await db.update(clips).set({ ...patch, start, end, ...(stale ? { status: "planned" } : {}) }).where(eq(clips.id, id));
  return c.projectId;
}

/** After a stage: the project is done once every candidate is rendered, otherwise it is a draft again. */
export async function settleClipProject(id: number) {
  const [p, list] = await Promise.all([getClipProject(id), listClips(id)]);
  const done = list.length > 0 && list.every((c) => c.status === "done");
  await db.update(clipProjects).set({ status: done ? "done" : "draft", stageDone: p.stage, error: null, updatedAt: new Date() }).where(eq(clipProjects.id, id));
}

const thumbOf = (folder: string) => `${folder}/thumb-1.jpg`; // how extractFrames names a single frame

/** A frame of the source video as the project's thumbnail; the card keeps YouTube's thumbnail when this fails. */
export async function makeClipThumb(id: number) {
  const p = await getClipProject(id);
  if (!p.folder || !canPreview(p.source)) return;
  try {
    await extractFrames(p.source, `${p.folder}/thumb`, [0.2]);
  } catch (e) {
    console.warn(`[clipping] no thumbnail for project #${id}:`, e instanceof Error ? e.message : e);
  }
}

/** The project's picture: a frame of its video, else YouTube's thumbnail while the link is not downloaded yet, else none. */
export async function clipThumb(p: Pick<ClipProject, "folder" | "source">): Promise<string | null> {
  if (p.folder && (await fs.stat(resolveMedia(thumbOf(p.folder))).then(() => true, () => false))) return thumbOf(p.folder);
  return youTubeThumb(p.source);
}

/** Thumbnails of many projects at once (the list page). */
export const clipThumbs = (ps: Pick<ClipProject, "folder" | "source">[]) => Promise.all(ps.map(clipThumb));

/** Remove a clip and its renders (the source video is not the clip's). Returns the clip's project. */
export async function deleteClip(id: number) {
  const c = await getClip(id);
  for (const f of [c.video, c.cover]) if (f) await removeMedia(f).catch(() => {});
  await db.delete(clips).where(eq(clips.id, id));
  return c.projectId;
}

export async function deleteClipProject(id: number) {
  const p = await getClipProject(id);
  if (p.status === "running") throw new Error("Proyek sedang diproses, tunggu selesai dulu.");
  await removeMedia(p.folder).catch(() => {});
  await db.delete(clips).where(eq(clips.projectId, id)); // SQLite runs without foreign keys here: remove them ourselves
  await db.delete(clipProjects).where(eq(clipProjects.id, id));
}

export async function openClipFolder(id: number) {
  openMediaFolder((await getClipProject(id)).folder);
}
