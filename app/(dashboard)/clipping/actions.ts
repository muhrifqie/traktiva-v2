"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  createClipProject, deleteClipProject as removeProject, deleteClip as removeClip, insertClip, openClipFolder, updateClip as editClip,
} from "@/lib/clipping/projects";
import { CLIP_PLATFORMS, CLIP_TEMPLATES } from "@/lib/clipping/shared";
import { db } from "@/lib/db";
import { clipProjects } from "@/lib/db/schema";

// Server actions of Clipping (/clipping). Every input is validated here: the forms are a convenience, not the guard.

const Id = z.number().int().positive();

const Options = z
  .object({
    platforms: z.array(z.enum(CLIP_PLATFORMS)).min(1, "Pilih minimal satu platform"),
    template: z.enum(CLIP_TEMPLATES),
    maxClips: z.number().int().min(1).max(20),
    minSec: z.number().int().min(5).max(300),
    maxSec: z.number().int().min(6).max(600),
    language: z.enum(["auto", "id"]),
  })
  .refine((o) => o.maxSec > o.minSec, "Durasi maksimal harus lebih besar dari minimal");

const NewProject = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(120, "Judul maksimal 120 karakter"),
  source: z.union([
    z.object({ kind: z.literal("file"), path: z.string().min(1, "Pilih file video dulu").max(1000) }),
    z.object({
      kind: z.literal("url"),
      url: z.string().regex(/^https:\/\/(www\.)?(youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\/)[\w-]{11}/, "Masukkan link video YouTube (youtube.com atau youtu.be)"),
    }),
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
