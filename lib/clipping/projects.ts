import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { count, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { clipProjects, clips, type Clip, type ClipProject } from "@/lib/db/schema";
import { MEDIA_DIR, openMediaFolder, probeMedia, removeMedia, toRel } from "@/lib/media";
import { SOURCE_EXTENSIONS, type ClipOptions } from "@/lib/clipping/shared";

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
  } catch (e) {
    // leave no half-made project behind
    await db.delete(clipProjects).where(eq(clipProjects.id, id)).catch(() => {});
    await fs.rm(abs, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  return id;
}

/** A clip is at least one second long and ends inside the source video (known once it is probed or downloaded). */
export async function assertClipRange(projectId: number, start: number, end: number) {
  if (!(end - start >= 1)) throw new Error("Clip minimal 1 detik: akhir harus setelah awal.");
  const p = await getClipProject(projectId);
  if (p.duration && end > p.duration + 0.5) throw new Error("Akhir clip melebihi durasi video.");
}

/** A new candidate at the end of the list: "Clip n" until it gets a real title. Returns the clip's project. */
export async function insertClip(projectId: number, start: number, end: number) {
  await assertClipRange(projectId, start, end);
  const [{ n }] = await db.select({ n: count() }).from(clips).where(eq(clips.projectId, projectId));
  await db.insert(clips).values({ projectId, start, end, title: `Clip ${n + 1}`, tags: [] });
  return projectId;
}

/** Change what a clip says or where it sits in the source. Returns the clip's project. */
export async function updateClip(id: number, patch: Partial<Pick<Clip, "start" | "end" | "title" | "hook" | "coverTitle" | "caption" | "tags" | "selected">>) {
  const c = await getClip(id);
  const start = patch.start ?? c.start;
  const end = patch.end ?? c.end;
  await assertClipRange(c.projectId, start, end);
  await db.update(clips).set({ ...patch, start, end }).where(eq(clips.id, id));
  return c.projectId;
}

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
