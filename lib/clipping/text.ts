import { CAPTION_LOOKS, DEFAULT_CAPTION_STYLE, DEFAULT_SAFE, SAFE_PRESETS, autoCaptions, drawCaption, wordTimes, type CaptionStyle, type Layer, type SafeArea } from "@/lib/edit";
import { CLIP_LAYOUTS, clipLength, clipTimeline, pictureBox, type ClipEdit, type ClipStyle, type ClipText } from "@/lib/clipping/shared";
import type { Cue } from "@/lib/clipping/srt";

// The text drawn over a clip — its hook card and the captions — with the Studio editor's caption engine (lib/edit.ts):
// ready-made looks, fonts, entrance animations and the highlighted spoken word. One drawing code paints the live
// preview in the page and the stills that are burned into the rendered clip, so what is seen is what is rendered.
// No "server-only" and no DOM here: the page, the browser and the server all import it.

const looks = (ids: string[], y: number) =>
  ids.flatMap((id) => {
    const l = CAPTION_LOOKS.find((x) => x.id === id);
    // still by default: an entrance (and exit) is picked on its own and kept when the look changes
    return l ? [{ id, label: l.label, use: l.use, style: { ...DEFAULT_CAPTION_STYLE, ...l.style, y, anim: "none", out: false } satisfies CaptionStyle }] : [];
  });

/** Every look, the ones that suit the job first. */
const ordered = (first: string[]) => [...first, ...CAPTION_LOOKS.map((l) => l.id).filter((id) => !first.includes(id))];
/** Ready-made looks for the hook card (each sits near the top of the clip). */
export const TITLE_LOOKS = looks(ordered(["hook", "bold", "komik", "kartun", "film", "horor", "mewah", "motivasi", "retro", "jalanan", "promo", "urgent", "malam", "gaming"]), 0.17);
/** Ready-made looks for the captions (each sits in the lower third). */
export const SUBTITLE_LOOKS = looks(ordered(["karaoke", "review", "podcast", "sinetron", "kartun", "gaming", "beritatv", "bersih", "estetik", "pastel", "coretan", "santai"]), 0.72);

/** The watermark's own look: small and quiet, under the hook card (the top belongs to the hook). */
export const DEFAULT_MARK: NonNullable<ClipStyle["mark"]> = {
  on: false,
  text: "",
  look: "mark",
  style: { ...DEFAULT_CAPTION_STYLE, preset: "minimal", font: "jakarta", size: 0.034, x: 0.5, y: 0.36, upper: false, anim: "none", out: false, karaoke: false, color: "#ffffff", shadow: 0.6, stroke: null },
};

/** Does this clip carry any drawn text (the stills the render burns in)? */
export const hasClipText = (s: ClipStyle) => s.title.on || s.subtitle.on || (!!s.mark?.on && !!s.mark.text.trim());

export const DEFAULT_CLIP_STYLE: ClipStyle = {
  layout: "crop",
  focus: 50,
  resolution: 1080,
  title: { on: true, look: "hook", sec: 3.5, style: TITLE_LOOKS[0]?.style ?? DEFAULT_CAPTION_STYLE },
  subtitle: { on: true, look: "karaoke", words: 3, style: SUBTITLE_LOOKS[0]?.style ?? DEFAULT_CAPTION_STYLE },
};

/** The project's style, with anything missing filled in (also projects styled before the app drew the text itself). */
export function clipStyleOf(o: { style?: ClipStyle }): ClipStyle {
  const s = o.style;
  if (!s || typeof s.title !== "object" || typeof s.subtitle !== "object") return DEFAULT_CLIP_STYLE;
  return {
    ...DEFAULT_CLIP_STYLE,
    ...s,
    title: { ...DEFAULT_CLIP_STYLE.title, ...s.title, style: { ...DEFAULT_CAPTION_STYLE, ...s.title.style } },
    subtitle: { ...DEFAULT_CLIP_STYLE.subtitle, ...s.subtitle, style: { ...DEFAULT_CAPTION_STYLE, ...s.subtitle.style } },
    mark: s.mark ? { ...DEFAULT_MARK, ...s.mark, style: { ...DEFAULT_MARK.style, ...s.mark.style } } : undefined,
  };
}

/** Where an app's own buttons and caption leave the picture free; text stays inside it. */
const SAFE: Record<string, SafeArea> = Object.fromEntries(SAFE_PRESETS.map((p) => [p.id, p.safe]));
export const clipSafe = (platform: string): SafeArea => SAFE[platform] ?? DEFAULT_SAFE;

const labelOf = (list: readonly { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? list[0]?.label ?? "";
/** A few words for the "Gaya video" button. */
export const styleSummary = (s: ClipStyle) =>
  [labelOf(CLIP_LAYOUTS, s.layout), s.title.on ? "Judul " + labelOf(TITLE_LOOKS, s.title.look) : "Tanpa judul", s.subtitle.on ? labelOf(SUBTITLE_LOOKS, s.subtitle.look) : "Tanpa subtitle", s.resolution].join(" · ");

export type ClipSpan = { start: number; end: number; edit?: ClipEdit | null };

/** The transcript of one clip in the clip's own time (following its sound: J/L cuts included), cut into captions of at most `words` words. */
export function clipCaptions(cues: Cue[], clip: ClipSpan, words: number) {
  const inside = clipTimeline(clip).audio.flatMap((a) =>
    cues
      .filter((c) => c.end > a.src + 0.05 && c.start < a.src + a.dur - 0.05)
      .map((c) => {
        const from = Math.max(c.start, a.src), to = Math.min(c.end, a.src + a.dur);
        return { start: a.at + (from - a.src), dur: to - from, text: c.text };
      }),
  );
  return autoCaptions(inside, words);
}

/** Everything drawn over a clip, in paint order: the hook card first, then the captions. With karaoke, one still per spoken word. */
export function clipLayers(clip: ClipSpan & { hook: string }, cues: Cue[], style: ClipStyle, safe: SafeArea): Layer[] {
  const out: Layer[] = [];
  const add = (id: string, text: string, start: number, end: number, st: CaptionStyle) => {
    if (!text.trim() || end <= start) return;
    const base = JSON.stringify([text, st, safe]);
    if (!st.karaoke) {
      out.push({ id, kind: "caption", start, end, anim: st.anim, out: st.out, key: base, draw: (ctx, W, H) => drawCaption(ctx, W, H, text, st, safe) });
      return;
    }
    const t = wordTimes({ start, end, text });
    for (let i = 0; i < t.length - 1; i++)
      out.push({ id, kind: "caption", start: t[i], end: t[i + 1], anim: i === 0 ? st.anim : "none", out: st.out && i === t.length - 2, key: `${base}#${i}`, draw: (ctx, W, H) => drawCaption(ctx, W, H, text, st, safe, i) });
  };
  const len = clipLength(clip);
  if (style.title.on) add("hook", clip.hook, 0, Math.min(style.title.sec, len), style.title.style);
  if (style.subtitle.on) for (const c of clipCaptions(cues, clip, style.subtitle.words)) add(c.id, c.text, c.start, c.end, style.subtitle.style);
  if (style.mark?.on) add("mark", style.mark.text, 0, len, { ...style.mark.style, karaoke: false });
  return out;
}

/** The source picture in a 9:16 frame (W×H), the way the render cuts it (lib/clipping/render.ts): black or a blurred backdrop, the picture on top. */
export function drawPicture(ctx: CanvasRenderingContext2D, src: CanvasImageSource, vw: number, vh: number, W: number, H: number, style: ClipStyle) {
  const w = vw || 16, h = vh || 9;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  if (style.layout === "blur") {
    const fill = Math.max(W / w, H / h);
    ctx.save();
    ctx.filter = "blur(14px) brightness(0.35)"; // dimmed, so text burned into the source does not read as a ghost copy
    ctx.drawImage(src, (W - w * fill) / 2, (H - h * fill) / 2, w * fill, h * fill);
    ctx.restore();
  }
  const b = pictureBox(w, h, W, H, style);
  ctx.drawImage(src, b.x, b.y, b.w, b.h);
}

/** The style a clip is rendered in: its own (set in the clip editor) or the project's; the resolution is always the project's. */
export function clipStyleFor(o: { style?: ClipStyle }, clip: { style?: ClipStyle | null }): ClipStyle {
  const project = clipStyleOf(o);
  return clip.style ? { ...clipStyleOf({ style: clip.style }), resolution: project.resolution } : project;
}

export const lookStyle = (list: { id: string; style: CaptionStyle }[], id: string): CaptionStyle => list.find((x) => x.id === id)?.style ?? list[0]?.style ?? DEFAULT_CAPTION_STYLE;
/** A look picked for a text: its font, colours and place; the animation chosen for the text stays. */
export const applyLook = (t: ClipText, list: { id: string; style: CaptionStyle }[], id: string): ClipText => ({ on: true, look: id, style: { ...lookStyle(list, id), anim: t.style.anim, out: t.style.out } });
