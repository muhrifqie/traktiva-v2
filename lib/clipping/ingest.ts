import "server-only";
import { Cancelled } from "@/lib/jobs";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { clipProjects } from "@/lib/db/schema";
import { resolveMedia, toRel } from "@/lib/media";
import { EngineFailure, engineFile, enginePython, engineResult, runClipCli, setClipProgress } from "@/lib/clipping/engine";
import { getClipProject, makeClipThumb, settleClipProject } from "@/lib/clipping/projects";
import { videoIdOf } from "@/lib/clipping/shared";

// Transcript. A YouTube link has captions of its own on YouTube: those are taken in seconds and the engine only
// downloads the video. Everything else (a file, a link without captions) is transcribed on this device, which takes
// minutes. The transcript goes into the project row; a downloaded video is linked into the project folder so the
// player and the gallery see it like any local source.

type Ingest = { ok?: boolean; error?: string; project_id?: string; video_path?: string; srt_path?: string | null; duration_sec?: number };
type Caption = { text: string; start: number; duration: number };

// Which captions: Indonesian first, then English, then whatever the video has; the creator's own before the automatic ones.
const CAPTIONS = `
import json, sys
from youtube_transcript_api import YouTubeTranscriptApi
try:
    found = list(YouTubeTranscriptApi().list(sys.argv[1]))
    want = sys.argv[2].split(",")
    best = sorted(found, key=lambda t: (want.index(t.language_code) if t.language_code in want else len(want), t.is_generated))[0]
    print(json.dumps([{"text": s.text, "start": s.start, "duration": s.duration} for s in best.fetch()], ensure_ascii=False))
except Exception as e:
    print(json.dumps({"error": type(e).__name__ + ": " + str(e)[:200]}))
`;

/** The captions YouTube has for a video, or null (none, YouTube refusing, the tool missing): the device takes over then. */
const youTubeCaptions = (py: string, videoId: string) =>
  new Promise<Caption[] | null>((resolve) =>
    execFile(py, ["-c", CAPTIONS, videoId, "id,en"], { windowsHide: true, timeout: 45_000, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: "1" } }, (err, out) => {
      try {
        const j = JSON.parse(out.trim().split("\n").at(-1) ?? "") as Caption[] | { error?: string };
        if (!Array.isArray(j)) throw new Error(j.error);
        const list = j.filter((c) => c.text?.trim() && Number.isFinite(c.start) && Number.isFinite(c.duration));
        if (!list.length) throw new Error("no captions");
        resolve(list);
      } catch (e) {
        console.warn(`[clipping] no YouTube captions for ${videoId} (${err ? "exit " + err.code + ", " : ""}${e instanceof Error ? e.message : e}); transcribing on this device`);
        resolve(null);
      }
    }),
  );

const stamp = (t: number) => {
  const ms = Math.max(0, Math.round(t * 1000));
  return [Math.floor(ms / 3600000), Math.floor((ms % 3600000) / 60000), Math.floor((ms % 60000) / 1000)].map((n) => String(n).padStart(2, "0")).join(":") + `,${String(ms % 1000).padStart(3, "0")}`;
};

/** Captions as an SRT file. YouTube's lines overlap (one runs to the end of its sentence, under the next ones), so each ends where the next begins. */
export function captionsToSrt(list: Caption[]) {
  return list
    .map((c, i) => {
      const next = list[i + 1]?.start ?? Infinity;
      const end = next > c.start ? Math.min(c.start + c.duration, Math.max(next, c.start + 0.4)) : c.start + c.duration;
      return `${i + 1}\n${stamp(c.start)} --> ${stamp(end)}\n${c.text.replace(/\s+/g, " ").trim()}\n`;
    })
    .join("\n");
}

const LISTENING = "Mengenali ucapan di perangkat ini (bisa beberapa menit)";
/** What the engine reports when YouTube asks the caller to prove it is not a bot. The app stops there; it never tries to get around the check. */
const BOT_CHECK = /not a bot|RequestBlocked|IpBlocked/i;

export async function transcribeProject(id: number) {
  const p = await getClipProject(id);
  const videoId = videoIdOf(p.source);
  const dir = resolveMedia(p.folder);

  // what the card and the status bar say while the engine works on its own
  let quiet = Date.now(); // when the engine last said something; silence this long means it is listening
  let listening = !videoId;
  const tell = setInterval(() => {
    if (listening && Date.now() - quiet > 20_000) void setClipProgress(id, LISTENING).catch(() => {});
  }, 5000);
  const onProgress = (text: string) => {
    quiet = Date.now();
    void setClipProgress(id, text).catch(() => {});
  };

  let captions: Caption[] | null = null;
  if (videoId) {
    await setClipProgress(id, "Mengambil transkrip dari YouTube…");
    const py = await enginePython().catch(() => null);
    captions = py ? await youTubeCaptions(py, videoId) : null;
    listening = !captions;
  }

  let r: Ingest;
  try {
    const args = ["ingest", videoId ? p.source : resolveMedia(p.source)];
    if (captions) {
      const srt = path.join(dir, "transkrip.srt");
      await fs.writeFile(srt, captionsToSrt(captions));
      args.push("--srt", srt, "--no-transcribe");
    }
    await setClipProgress(id, videoId ? "Mengunduh video…" : "Menyiapkan video…");
    r = engineResult<Ingest>(await runClipCli(id, [...args, "--name", p.title], onProgress));
  } catch (e) {
    if (!(e instanceof EngineFailure)) throw e;
    console.warn(`[clipping] ingest of project #${id} failed: ${e.detail}`);
    throw new Error(
      BOT_CHECK.test(e.detail)
        ? "YouTube sedang membatasi permintaan dari perangkat atau jaringan ini (biasanya hilang sendiri dalam beberapa menit sampai beberapa jam). Tunggu lalu coba lagi, atau pakai videonya sebagai file lewat \"File di PC ini\"."
        : videoId
          ? "Video dari link ini gagal diunduh atau diproses. Pastikan linknya benar dan videonya bisa dibuka publik, lalu coba lagi."
          : "Video ini gagal diproses. Coba lagi; kalau tetap gagal, ubah videonya ke format MP4 dulu.",
    );
  } finally {
    clearInterval(tell);
  }
  if (!r.srt_path) throw new Error("Video ini tidak ada suaranya, jadi tidak ada yang bisa ditranskrip.");
  const transcript = await fs.readFile(engineFile(r.srt_path), "utf8");
  const values = { engineId: String(r.project_id ?? ""), transcript, duration: Number(r.duration_sec) || p.duration };
  if (videoId && r.video_path) {
    const dest = path.join(dir, "source.mp4");
    await fs.rm(dest, { force: true });
    await fs.link(engineFile(r.video_path), dest).catch(() => fs.copyFile(engineFile(r.video_path), dest)); // another drive: copy
    Object.assign(values, { source: toRel(dest) });
  }
  await db.update(clipProjects).set(values).where(eq(clipProjects.id, id));
  // machine captions mishear names and terms: the project's AI proofreads them before anyone cuts a clip. A failure
  // here leaves the transcript as it came (it can be corrected later from the project's menu); a cancel stops the stage.
  try {
    await (await import("@/lib/clipping/fix")).fixTranscript(id);
  } catch (e) {
    if (e instanceof Cancelled) throw e;
    console.warn(`[clipping] project #${id}: subtitles left uncorrected:`, e instanceof Error ? e.message : e);
  }
  await makeClipThumb(id); // its card shows a frame of the video from now on, instead of YouTube's thumbnail
  await settleClipProject(id);
}
