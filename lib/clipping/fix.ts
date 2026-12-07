import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { clipProjects, clips } from "@/lib/db/schema";
import { extractJson } from "@/lib/platforms/gemini";
import { throwIfCancelled } from "@/lib/jobs";
import { setClipProgress } from "@/lib/clipping/engine";
import { projectWriter } from "@/lib/clipping/plan";
import { getClipProject, listClips } from "@/lib/clipping/projects";
import { parseSrt, toSrt, type Cue } from "@/lib/clipping/srt";

// Subtitle correction: a transcript straight from YouTube's automatic captions or from on-device transcription
// mishears names ("Thom Haye" → "tom hai"), terms and spelling, and its timing overlaps. First the timing is made
// clean (no line runs into the next, none flashes by), then the project's AI proofreads the words in batches with
// the video's title, description and the owner's list of names as context. It may only fix a line, never rewrite
// it: an answer that changes a line's length too much is not taken.

const BATCH = 80;
const MIN_SEC = 0.4;

/** Timing without overlaps or flashes, and a line repeated right after itself (rolling captions) said once. */
export function tidyCues(input: Cue[]): Cue[] {
  const cues = [...input].sort((a, b) => a.start - b.start).map((c) => ({ ...c, text: c.text.replace(/\s+/g, " ").trim() }));
  const out: Cue[] = [];
  for (const c of cues) {
    const prev = out.at(-1);
    if (!c.text) continue;
    if (prev && prev.text.toLowerCase() === c.text.toLowerCase()) {
      prev.end = Math.max(prev.end, c.end);
      continue;
    }
    out.push(c);
  }
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1];
    const c = out[i];
    if (next && c.end > next.start) c.end = next.start;
    if (c.end - c.start < MIN_SEC) c.end = next ? Math.min(c.start + MIN_SEC, Math.max(next.start, c.start + 0.05)) : c.start + MIN_SEC;
    c.start = Math.round(c.start * 1000) / 1000;
    c.end = Math.round(c.end * 1000) / 1000;
  }
  return out;
}

const Fixes = z.array(z.object({ i: z.number().int(), text: z.string() }));
const tokens = (t: string) => t.toLowerCase().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);

/** 0–1: how alike two words are written (1 − edit distance / longer length). */
function alike(a: string, b: string) {
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

/**
 * A proofread line, not a rewritten one: about as many words as were said, and every new word sounds like one it
 * replaces (a misheard "Cangi" → "Changi"), is a number, or belongs to a name on the owner's list. A different
 * person or place ("Igor" → "Bojan") is a rewrite and is refused.
 */
function plausible(was: string, now: string, known: Set<string>) {
  if (!now || now.length > was.length * 1.8 + 20) return false;
  const a = tokens(was), b = tokens(now);
  if (Math.abs(a.length - b.length) > Math.max(2, Math.ceil(a.length * 0.4))) return false;
  const removed = [...a];
  const added: string[] = [];
  for (const w of b) {
    const k = removed.indexOf(w);
    if (k >= 0) removed.splice(k, 1);
    else added.push(w);
  }
  const joined = removed.join("");
  return added.every((w) => /^\d/.test(w) || known.has(w) || removed.some((r) => alike(r, w) >= 0.5) || alike(joined, w) >= 0.6);
}

export async function fixTranscript(id: number) {
  const p = await getClipProject(id);
  const cues = tidyCues(parseSrt(p.transcript ?? ""));
  if (!cues.length) throw new Error("Transkrip kosong; tidak ada yang bisa dikoreksi.");
  const ask = await projectWriter(p.options.writer);
  const context = [
    `Video title: "${p.title}".`,
    p.options.about ? `About the video: ${p.options.about}` : "",
    p.options.glossary?.trim() ? `Names and terms that must be spelled exactly like this: ${p.options.glossary.trim()}` : "",
  ].filter(Boolean).join("\n");

  const known = new Set(tokens(p.options.glossary ?? ""));
  const parts = Math.ceil(cues.length / BATCH);
  let changed = 0, failed = 0;
  for (let n = 0; n < parts; n++) {
    throwIfCancelled();
    await setClipProgress(id, `AI mengoreksi subtitle (bagian ${n + 1} dari ${parts})…`);
    const from = n * BATCH;
    const batch = cues.slice(from, from + BATCH);
    const prompt = `You proofread the automatic subtitles of a video. They were transcribed by a machine, so names, terms and spelling are often misheard.
${context}
Subtitle lines (the number in brackets is the line's id):
${batch.map((c, k) => `[${from + k}] ${c.text}`).join("\n")}
Fix only what was misheard or misspelled: names of people, teams, clubs, places, brands and games, technical and slang terms, spelling, capital letters and punctuation. Write numbers as digits. Keep the language and the words that were actually said: never translate, summarize, add, drop or reorder content, and keep every line about as long as it is. Leave a line alone when it is already right.
Use a name from the list only where the line clearly sounds like that name; a name that sounds different is another person or place and stays as heard. Never guess.
Return ONLY JSON: [{"i": <line id>, "text": "<corrected line>"}] with just the lines you changed, or [] when none need a fix.`;
    try {
      let fixes: z.infer<typeof Fixes> | null = null;
      // an answer that is not the asked JSON gets one more try
      for (let attempt = 0; attempt < 2 && !fixes; attempt++) {
        throwIfCancelled();
        try {
          const r = Fixes.safeParse(extractJson<unknown>(await ask(prompt)));
          if (r.success) fixes = r.data;
        } catch (e) {
          if (attempt) throw e;
        }
      }
      if (!fixes) throw new Error("jawaban AI tidak bisa dibaca");
      for (const f of fixes) {
        const c = cues[f.i];
        const text = f.text.replace(/\s+/g, " ").trim();
        if (!c || f.i < from || f.i >= from + batch.length || text === c.text || !plausible(c.text, text, known)) continue;
        c.text = text;
        changed++;
      }
    } catch (e) {
      failed++;
      console.warn(`[clipping] subtitle correction of project #${id}, part ${n + 1}:`, e instanceof Error ? e.message : e);
    }
  }
  if (failed === parts) throw new Error("AI gagal mengoreksi subtitle. Coba lagi, atau ganti AI pemilih clip di menu ⋯.");
  await db.update(clipProjects).set({ transcript: toSrt(cues) }).where(eq(clipProjects.id, id));
  // the captions of rendered clips may have changed
  if (changed) for (const c of await listClips(id)) if (c.status === "done") await db.update(clips).set({ status: "planned" }).where(eq(clips.id, c.id));
  return changed;
}
