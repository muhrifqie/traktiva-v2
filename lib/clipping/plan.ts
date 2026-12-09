import "server-only";
import { z } from "zod";
import { getSettings, writingRules } from "@/lib/settings";
import { geminiAccount } from "@/lib/prompt-writer";
import { askWriter, askWriterAs } from "@/lib/writer";
import { PLATFORM_NOTES, PLATFORM_REPLACE, applyRules } from "@/lib/writing";
import { extractJson } from "@/lib/platforms/gemini";
import { throwIfCancelled } from "@/lib/jobs";
import { setClipProgress } from "@/lib/clipping/engine";
import { getClipProject, insertClip, listClips, settleClipProject } from "@/lib/clipping/projects";
import { parseSrt, type Cue } from "@/lib/clipping/srt";
import { CLIP_PLATFORM_LABEL } from "@/lib/clipping/shared";

// AI pick: the transcript is cut into windows short enough for one prompt each (the web writers take one prompt at
// a time), Traktiva's own writer names the best moments of every window, and the best of those become candidates.

const Pick = z.object({
  start: z.number().min(0),
  end: z.number().positive(),
  title: z.string().optional(),
  hook: z.string().optional(),
  cover_title: z.string().optional(),
  caption: z.string().optional(),
  tags: z.array(z.string()).optional(),
  score: z.number().optional(),
});
type PickT = z.infer<typeof Pick>;

const WINDOW_SEC = 15 * 60;
const MIN_CLIP_SEC = 5;

/** Groups cues into windows of at most 15 minutes, cut at the longest pause. */
function windows(cues: Cue[]): Cue[][] {
  const out: Cue[][] = [];
  let cur: Cue[] = [];
  for (const cue of cues) {
    if (cur.length && (cue.end - cur[0].start > WINDOW_SEC || cue.start - cur.at(-1)!.end > 20)) {
      out.push(cur);
      cur = [];
    }
    cur.push(cue);
  }
  if (cur.length) out.push(cur);
  return out;
}

const clean = (s: string | undefined, max: number, fallback = "") => applyRules((s ?? "").replace(/\s+/g, " ").trim()).slice(0, max) || fallback;

/** Does `c` mostly lie inside one of the clips the project already has? */
const overlaps = (c: { start: number; end: number }, have: { start: number; end: number }[]) =>
  have.some((h) => Math.min(c.end, h.end) - Math.max(c.start, h.start) > (c.end - c.start) / 2);

/** The AI a project's jobs ask (its model pick, else Pengaturan's writer): a prompt in, the answer's text out. */
export async function projectWriter(writer: string | undefined) {
  const pick = writer ?? "default";
  // Gemini (and the ChatGPT fallback) need a logged-in Google account; an API or a named writer does not
  const own = pick === "default" ? ["cli", "api"].includes(getSettings().writer?.mode ?? "") : pick.startsWith("api:") || pick.startsWith("cli:");
  const g = own ? null : await geminiAccount();
  return (prompt: string) => (pick === "default" ? askWriter(g?.sessionKey ?? "", prompt) : askWriterAs(pick, prompt)).then((r) => r.text);
}

export async function planProject(id: number) {
  const p = await getClipProject(id);
  if (!p.transcript) throw new Error("Buat transkripnya dulu.");
  const cues = parseSrt(p.transcript);
  if (!cues.length) throw new Error("Transkrip kosong; tidak ada yang bisa dipilih.");
  const o = p.options;
  const parts = windows(cues);
  const perWindow = Math.ceil(o.maxClips / parts.length) + 1;
  const ask = await projectWriter(o.writer);
  const rules = writingRules();
  const banned = [...PLATFORM_REPLACE, ...rules.replace].map((x) => `"${x.from}"`);
  const lang = o.language === "id" ? "in Indonesian" : "in the language of the transcript";

  const picks: PickT[] = [];
  let failure = "";
  for (const [i, part] of parts.entries()) {
    throwIfCancelled();
    await setClipProgress(id, `AI membaca bagian ${i + 1} dari ${parts.length}…`);
    const prompt = `You pick the best short clips from a video transcript, for ${CLIP_PLATFORM_LABEL[o.platforms[0]] ?? o.platforms[0]}. Each clip is ${o.minSec}–${o.maxSec} seconds long and must make sense on its own to someone who never saw the video.
Transcript (part ${i + 1} of ${parts.length}; the number in brackets is the second where the line starts):
${part.map((c) => `[${Math.round(c.start)}] ${c.text}`).join("\n")}
Choose at most ${perWindow} of the strongest moments: a hook in the very first seconds, one complete idea, no reference to earlier parts, nothing that needs the picture explained.
Return ONLY JSON: [{"start": <a transcript time>, "end": <a transcript time>, "title": "<max 8 words>", "hook": "<the opening line shown on the clip, max 12 words>", "cover_title": "<max 5 words>", "caption": "<2-3 sentences>", "tags": ["<tag>", "<tag>"], "score": <0-10, how likely this stops a scroll>, "reason": "<max 15 words>"}]
- Write the title, hook, cover_title, caption and tags ${lang}, casual like a creator talks.
- Quote the transcript for start and end; never invent numbers or claims that are not in it.
- Never write or say ${banned.join(", ")}; the call to action is to check the cart under the video.
- End every caption with that call to action (e.g. "${rules.cta}").
- ${PLATFORM_NOTES}`;
    // an answer that is not the asked JSON gets one more try; a part that still fails is skipped, not the whole project
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const parsed = z.array(Pick).safeParse(extractJson<unknown>(await ask(prompt)));
        if (parsed.success) {
          picks.push(...parsed.data);
          break;
        }
        failure = "jawaban AI tidak bisa dibaca";
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
      }
      throwIfCancelled();
      if (attempt === 1) await setClipProgress(id, `AI mencoba lagi bagian ${i + 1} dari ${parts.length}…`);
    }
  }
  if (!picks.length && failure) throw new Error(`AI gagal memilih clip: ${failure.slice(0, 200)}`);

  const duration = p.duration ?? cues.at(-1)!.end;
  const have = await listClips(id);
  const seen: { start: number; end: number }[] = have.map(({ start, end }) => ({ start, end }));
  const kept: (PickT & { length: number })[] = [];
  for (const raw of picks.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))) {
    const start = Math.max(0, Math.min(raw.start, duration - MIN_CLIP_SEC));
    const length = Math.min(Math.max(raw.end - raw.start, 0), o.maxSec, duration - start);
    if (length < MIN_CLIP_SEC) continue;
    const c = { ...raw, start, end: start + length, length };
    if (overlaps(c, seen)) continue; // the same moment twice, or one the user already cut by hand
    seen.push(c);
    kept.push(c);
    if (kept.length >= o.maxClips) break;
  }
  if (!kept.length) throw new Error("AI tidak menemukan clip yang cocok. Ubah panjang clip atau jumlahnya, lalu coba lagi.");
  for (const c of kept.sort((a, b) => a.start - b.start)) {
    await insertClip(id, c.start, c.end, {
      title: clean(c.title, 200),
      hook: clean(c.hook, 120),
      coverTitle: clean(c.cover_title, 120),
      caption: clean(c.caption, 2000),
      tags: [...new Set((c.tags ?? []).map((t) => applyRules(t.replace(/^#+\s*/, "").trim()).slice(0, 100)))].filter(Boolean).slice(0, 20),
      origin: "ai",
      score: c.score ?? null,
    });
  }
  await settleClipProject(id);
}
