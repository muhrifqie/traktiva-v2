// Dev check for Clipping without the UI (lib/clipping/projects.ts): a project made from a local video (linked, not
// copied), clip ranges, and the errors the pages rely on. Cleans up after itself.
//   npx tsx --conditions=react-server scripts/try-clipping.mts [video.mp4]
//   npx tsx --conditions=react-server scripts/try-clipping.mts --engine <video.mp4 | link YouTube>
// --engine also runs the real engine (needs AUTOCLIP_CLI): transcript, then a render of one manual clip.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpeg from "ffmpeg-static";
import { DEFAULT_CLIP_OPTIONS } from "@/lib/clipping/shared";
import { createClipProject, deleteClip, deleteClipProject, getClip, insertClip, listClipProjects, listClips, updateClip } from "@/lib/clipping/projects";

if (process.argv[2] === "--engine") {
  const src = process.argv[3];
  if (!src) throw new Error("Give a video file or a YouTube link after --engine.");
  const { inJob } = await import("@/lib/jobs");
  const { beginStage, clipEngine, runClipJob } = await import("@/lib/clipping/engine");
  const { transcribeProject } = await import("@/lib/clipping/ingest");
  const { renderProject } = await import("@/lib/clipping/render");
  const { createClipProject, deleteClipProject, getClipProject, insertClip, listClips, clipThumb } = await import("@/lib/clipping/projects");
  console.log("engine:", JSON.stringify(await clipEngine()));
  const id = await createClipProject({
    title: "try clipping engine",
    source: /^https?:\/\//.test(src) ? { kind: "url", url: src } : { kind: "file", path: src },
    options: DEFAULT_CLIP_OPTIONS,
  });
  console.log("thumbnail before transcript:", await clipThumb(await getClipProject(id)));
  let t = Date.now();
  // what the card and the status bar read while the stage runs
  const watch = setInterval(() => void getClipProject(id).then((r) => console.log(`  ${((Date.now() - t) / 1000).toFixed(1)}s  ${r.status} ${r.stage ?? ""} · ${r.progress ?? ""}`)), 700);
  await beginStage(id, "transkrip"); // what the page's button does
  await inJob(id, () => runClipJob(id, () => transcribeProject(id)));
  clearInterval(watch);
  let p = await getClipProject(id);
  console.log(`transcript: ${p.status} · stage done: ${p.stageDone} · ${Math.round(p.duration ?? 0)}s · ${p.transcript?.split(/\n(?=\d+\s*\n)/).length ?? 0} cues · source ${p.source} · ${Math.round((Date.now() - t) / 1000)}s`);
  console.log("first lines:", p.transcript?.split(/\n(?=\d+\s*\n)/).slice(0, 2).map((b) => b.split("\n").slice(2).join(" ")).join(" | "));
  console.log("thumbnail after transcript:", await clipThumb(p));
  if (p.engineId) {
    await insertClip(id, 30, 60, { title: "Try render", hook: "Hook cobaan", caption: "Caption cobaan.", tags: ["coba"] });
    t = Date.now();
    await beginStage(id, "render");
    await inJob(id, () => runClipJob(id, () => renderProject(id)));
    const [c, ...rest] = await listClips(id);
    p = await getClipProject(id);
    console.log(`render: clip ${c?.status} ${c?.video ?? c?.error} · cover ${c?.cover} · project ${p.status}${p.error ? ` (${p.error})` : ""} · ${Math.round((Date.now() - t) / 1000)}s`);
    for (const x of rest) console.log("unexpected extra clip", x.id);
  }
  await deleteClipProject(id);
  process.exit(p.status === "done" ? 0 : 1);
}

import { MEDIA_DIR } from "@/lib/media";

/** What an action must say when it refuses something. */
async function refuses(re: RegExp, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (re.test(msg)) return `✓ "${msg}"`;
    throw new Error(`expected /${re.source}/, got "${msg}"`);
  }
  throw new Error(`expected /${re.source}/, but the call went through`);
}

// a 3 s sample unless a real video is given
const file = process.argv[2] ?? path.join(os.tmpdir(), `traktiva-try-clipping-${process.pid}.mp4`);
if (!process.argv[2]) execFileSync(ffmpeg!, ["-y", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=15", "-t", "3", "-pix_fmt", "yuv420p", file], { stdio: "ignore" });
const note = path.join(os.tmpdir(), `traktiva-try-clipping-${process.pid}.txt`);
fs.writeFileSync(note, "not a video");
const project = (p: string) => createClipProject({ title: "try clipping", source: { kind: "file", path: p }, options: DEFAULT_CLIP_OPTIONS });

console.log("relative path:", await refuses(/lengkap/, () => project("video.mp4")));
console.log("missing file:", await refuses(/tidak ditemukan/, () => project(path.join(os.tmpdir(), `traktiva-try-clipping-${process.pid}-missing.mp4`))));
console.log("wrong format:", await refuses(/tidak didukung/, () => project(note)));

const id = await createClipProject({ title: "try clipping", source: { kind: "file", path: file }, options: DEFAULT_CLIP_OPTIONS });
const [row] = (await listClipProjects()).filter((p) => p.id === id);
const linked = fs.statSync(path.join(MEDIA_DIR, row.source));
console.log(`project ${id}: duration ${row.duration}s, source ${linked.nlink > 1 ? "hard-linked" : "copied"}, ${row.clips} clips`);

console.log("under 1 s:", await refuses(/minimal 1 detik/, () => insertClip(id, 1, 1.5)));
console.log("past the end:", await refuses(/melebihi durasi/, () => insertClip(id, 1, 99)));
await insertClip(id, 0.5, 2.5);
await insertClip(id, 1, 3.3); // half a second of slack for players that report a slightly longer time
const [first] = await listClips(id);
console.log(`clips: ${(await listClips(id)).map((c) => `${c.title} ${c.start}–${c.end}`).join(", ")}`);

const clip = await getClip(first!.id);
await updateClip(clip.id, { title: "Judul baru", tags: ["a", "b"], end: 2 });
console.log("edited:", await refuses(/melebihi durasi/, () => updateClip(clip.id, { end: 50 })), "|", JSON.stringify((await getClip(clip.id)).tags));
await deleteClip(clip.id);
console.log(`after delete: ${(await listClips(id)).length} clip(s)`);

await deleteClipProject(id);
console.log("project gone:", (await listClipProjects()).every((p) => p.id !== id), "| folder gone:", !fs.existsSync(path.join(MEDIA_DIR, row.folder)), "| original kept:", fs.existsSync(file));
if (!process.argv[2]) fs.rmSync(file, { force: true });
fs.rmSync(note, { force: true });
process.exit(0);
