"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { loadCaptionFonts } from "@/lib/caption-fonts";
import { blitCaption, type Box } from "@/lib/edit";
import { clipLayers, clipSafe, drawPicture } from "@/lib/clipping/text";
import { barBox, clipTimeline, pictureBox, type ClipEdit, type ClipStyle } from "@/lib/clipping/shared";
import type { Cue } from "@/lib/clipping/srt";

// A clip played the way it will be rendered, live: its A-roll parts one after another, cut to 9:16 in the chosen
// layout, the B-roll over them, the sound switching parts where its J/L-cuts say (a second media element on its own
// clock), and the hook card and the captions drawn over it all, entrance animations and the highlighted word
// included. The drawing code is the one that makes the stills of the render (lib/clipping/text.ts) and the timeline
// is the render's (clipTimeline), so nothing here is an approximation.
// Like the YouTube editor's monitor: it can be scrubbed, and it reports what is on screen so the page can let the
// user drag it.

const W = 360, H = 640; // the stage's size; text scales with it like it does in the render

export type StageHandle = { seek: (sec: number) => void }; // sec = time inside the clip
/** What is on screen right now: where each was painted, in the canvas's pixels. */
export type OnScreen = { title: Box | null; caption: Box | null; mark: Box | null; pic: Box | null; vw: number; vh: number; w: number; h: number };

export function ClipStage({
  ref,
  src,
  clip,
  cues,
  style,
  platform,
  playing,
  mediaSrc,
  onScreen,
  onTime,
}: {
  ref?: React.Ref<StageHandle>;
  src: string;
  clip: { start: number; end: number; hook: string; title: string; edit?: ClipEdit | null };
  cues: Cue[];
  style: ClipStyle;
  platform: string;
  playing: boolean;
  mediaSrc: (file: string) => string; // the URL of a B-roll file
  onScreen?: (s: OnScreen) => void;
  onTime?: (sec: number) => void;
}) {
  const video = useRef<HTMLVideoElement | null>(null); // the picture (muted): plays the A-roll parts one after another
  const sound = useRef<HTMLVideoElement | null>(null); // the sound, on its own clock: a J/L-cut switches it before/after the picture
  const extras = useRef(new Map<string, HTMLVideoElement | HTMLImageElement>()); // B-roll media by id
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const part = useRef(0); // which A-roll part the picture is in
  const [fonts, setFonts] = useState(0); // bumped when the caption fonts are ready
  const tl = useMemo(() => clipTimeline(clip), [clip]);
  const broll = useMemo(() => clip.edit?.broll ?? [], [clip]);
  const layers = useMemo(() => clipLayers(clip, cues, style, clipSafe(platform)), [clip, cues, style, platform]);
  const callbacks = useRef({ onScreen, onTime, playing });
  useEffect(() => {
    callbacks.current = { onScreen, onTime, playing };
  });

  /** Put the picture and the sound at `sec` of the clip. */
  const place = (sec: number) => {
    const T = Math.max(0, Math.min(sec, tl.length - 0.05));
    const k = Math.max(0, tl.video.findLastIndex((x) => x.at <= T + 1e-3));
    part.current = k;
    if (video.current) video.current.currentTime = tl.video[k].src + (T - tl.video[k].at);
    const a = tl.audio.findLast((x) => x.at <= T + 1e-3) ?? tl.audio[0];
    if (sound.current && a) sound.current.currentTime = a.src + (T - a.at);
  };

  useImperativeHandle(ref, () => ({ seek: place }));

  useEffect(() => {
    loadCaptionFonts().then(() => setFonts(1), () => {});
  }, []);

  // a changed clip (trim, parts, a J/L-cut) starts from its beginning
  useEffect(() => {
    place(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `place` reads the timeline of this render
  }, [tl, src]);

  useEffect(() => {
    if (sound.current) sound.current.volume = Math.min(1, style.volume ?? 1); // a browser plays at most at full volume; louder is heard in the render
  }, [style.volume]);

  useEffect(() => {
    for (const m of [video.current, sound.current]) {
      if (!m) continue;
      if (playing) void m.play().catch(() => {});
      else m.pause();
    }
    if (!playing) for (const m of extras.current.values()) if (m instanceof HTMLVideoElement) m.pause();
  }, [playing, tl, src]);

  useEffect(() => {
    const v = video.current, cv = canvas.current;
    if (!v || !cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext("2d")!;
    const full = document.createElement("canvas"); // each still is drawn once, whole-frame, then kept cropped
    full.width = W * dpr;
    full.height = H * dpr;
    const fctx = full.getContext("2d")!;
    const stills = new Map<string, { c: HTMLCanvasElement; box: Box }>();
    let shown = ""; // which texts were last reported as on screen
    let reported = -1; // the clip time last reported
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (v.readyState < 2 || !fonts) return;
      // the picture's part; at its end the next part, after the last one the first again
      let k = Math.min(part.current, tl.video.length - 1);
      const cur = tl.video[k];
      if (v.currentTime >= cur.src + cur.dur - 0.04 || v.currentTime < cur.src - 0.5) {
        if (v.currentTime >= cur.src + cur.dur - 0.04) k = (k + 1) % tl.video.length;
        part.current = k;
        v.currentTime = tl.video[k].src;
        if (k === 0 && sound.current && tl.audio[0]) sound.current.currentTime = tl.audio[0].src;
        return;
      }
      const t = cur.at + (v.currentTime - cur.src);
      // the sound follows the clip's clock (it switches parts at its own places)
      const s = sound.current;
      const a = tl.audio.findLast((x) => x.at <= t + 1e-3);
      if (s && a) {
        const want = a.src + (t - a.at);
        if (Math.abs(s.currentTime - want) > 0.3) s.currentTime = want;
      }
      const w = cv.width, h = cv.height;
      drawPicture(ctx, v, v.videoWidth, v.videoHeight, w, h, style);
      // B-roll over the picture while it is on, filling the frame from its centre
      for (const r of broll) {
        const m = extras.current.get(r.id);
        if (!m) continue;
        const on = t >= r.at && t < r.at + r.dur;
        if (m instanceof HTMLVideoElement) {
          if (!on) {
            if (!m.paused) m.pause();
            continue;
          }
          const want = r.from + (t - r.at);
          if (Math.abs(m.currentTime - want) > 0.3) m.currentTime = want;
          if (callbacks.current.playing && m.paused) void m.play().catch(() => {});
          if (m.readyState < 2) continue;
        } else if (!on || !m.complete || !m.naturalWidth) continue;
        const mw = m instanceof HTMLVideoElement ? m.videoWidth : m.naturalWidth;
        const mh = m instanceof HTMLVideoElement ? m.videoHeight : m.naturalHeight;
        const z = Math.max(w / mw, h / mh) * r.zoom;
        ctx.drawImage(m, (w - mw * z) / 2, (h - mh * z) / 2, mw * z, mh * z);
      }
      if (style.bar?.on) {
        const b = barBox(style.bar, w, h, t, tl.length);
        ctx.fillStyle = style.bar.color;
        ctx.fillRect(b.x, b.y, b.w, b.h);
      }
      let title: Box | null = null, caption: Box | null = null, mark: Box | null = null;
      let titleKey = "", captionKey = "", markKey = "";
      for (const l of layers) {
        if (t < l.start || t >= l.end) continue;
        let st = stills.get(l.key);
        if (!st) {
          if (stills.size > 400) stills.clear();
          fctx.clearRect(0, 0, w, h);
          const box = l.draw(fctx, w, h);
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(box.w));
          c.height = Math.max(1, Math.round(box.h));
          c.getContext("2d")!.drawImage(full, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
          stills.set(l.key, (st = { c, box }));
        }
        blitCaption(ctx, st.c, st.box, h, l.anim, t - l.start, 0, 0, !!l.out, l.end - t);
        if (l.id === "hook") {
          title = st.box;
          titleKey = l.key;
        } else if (l.id === "mark") {
          mark = st.box;
          markKey = l.key;
        } else {
          caption = st.box;
          captionKey = l.key;
        }
      }
      const pic = pictureBox(v.videoWidth, v.videoHeight, w, h, style);
      const key = `${titleKey}|${captionKey}|${markKey}|${w}|${pic.x}|${pic.y}|${pic.w}`;
      if (key !== shown) {
        shown = key;
        callbacks.current.onScreen?.({ title, caption, mark, pic, vw: v.videoWidth, vh: v.videoHeight, w, h });
      }
      if (callbacks.current.onTime && Math.abs(t - reported) > 0.15) {
        reported = t;
        callbacks.current.onTime(Math.max(0, t));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [tl, broll, layers, style, fonts]);

  const keep = (id: string) => (m: HTMLVideoElement | HTMLImageElement | null) => {
    if (m) extras.current.set(id, m);
    else extras.current.delete(id);
  };
  return (
    <>
      <video ref={video} src={src} playsInline muted preload="auto" className="hidden" />
      <video ref={sound} src={src} playsInline preload="auto" className="hidden" />
      {broll.map((r) =>
        r.image && r.file ? (
          // eslint-disable-next-line @next/next/no-img-element -- drawn into the canvas, never shown itself
          <img key={r.id} ref={keep(r.id)} src={mediaSrc(r.file)} alt="" className="hidden" />
        ) : (
          <video key={r.id} ref={keep(r.id)} src={r.file ? mediaSrc(r.file) : src} playsInline muted preload="auto" className="hidden" />
        ),
      )}
      <canvas ref={canvas} className="block aspect-[9/16] h-full w-auto rounded-lg bg-black" />
    </>
  );
}
