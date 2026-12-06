"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { loadCaptionFonts } from "@/lib/caption-fonts";
import { blitCaption, type Box } from "@/lib/edit";
import { clipLayers, clipSafe, drawPicture } from "@/lib/clipping/text";
import type { ClipStyle } from "@/lib/clipping/shared";
import type { Cue } from "@/lib/clipping/srt";

// A clip played the way it will be rendered, live: the source video cut to 9:16 in the chosen layout with the hook
// card and the captions drawn over it, entrance animations and the highlighted word included. It is the same
// drawing code that makes the stills of the render (lib/clipping/text.ts), so nothing here is an approximation.
// Like the YouTube editor's monitor: it can be scrubbed, and it reports what text is on screen so the page can let
// the user drag it.

const W = 360, H = 640; // the stage's size; text scales with it like it does in the render

export type StageHandle = { seek: (sec: number) => void }; // sec = time inside the clip
/** The text on screen right now: where each was painted, in the canvas's pixels. */
export type OnScreen = { title: Box | null; caption: Box | null; w: number; h: number };

export function ClipStage({
  ref,
  src,
  clip,
  cues,
  style,
  platform,
  playing,
  onScreen,
  onTime,
}: {
  ref?: React.Ref<StageHandle>;
  src: string;
  clip: { start: number; end: number; hook: string; title: string };
  cues: Cue[];
  style: ClipStyle;
  platform: string;
  playing: boolean;
  onScreen?: (s: OnScreen) => void;
  onTime?: (sec: number) => void;
}) {
  const video = useRef<HTMLVideoElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [fonts, setFonts] = useState(0); // bumped when the caption fonts are ready
  const layers = useMemo(() => clipLayers(clip, cues, style, clipSafe(platform)), [clip, cues, style, platform]);
  const callbacks = useRef({ onScreen, onTime });
  useEffect(() => {
    callbacks.current = { onScreen, onTime };
  });

  useImperativeHandle(
    ref,
    () => ({
      seek: (sec) => {
        const v = video.current;
        if (v) v.currentTime = clip.start + Math.max(0, sec);
      },
    }),
    [clip],
  );

  useEffect(() => {
    loadCaptionFonts().then(() => setFonts(1), () => {});
  }, []);

  // the clip's stretch of the source, over and over
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.currentTime = clip.start;
    const loop = () => {
      if (v.currentTime >= clip.end - 0.03) v.currentTime = clip.start;
    };
    v.addEventListener("timeupdate", loop);
    return () => v.removeEventListener("timeupdate", loop);
  }, [clip, src]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (playing) void v.play().catch(() => {});
    else v.pause();
  }, [playing, clip, src]);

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
    let shown = ""; // which title and caption were last reported as on screen
    let reported = -1; // the video time last reported
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (v.readyState < 2 || !fonts) return;
      const w = cv.width, h = cv.height;
      drawPicture(ctx, v, v.videoWidth, v.videoHeight, w, h, style);
      const t = v.currentTime - clip.start;
      let title: Box | null = null, caption: Box | null = null;
      let titleKey = "", captionKey = "";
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
        } else {
          caption = st.box;
          captionKey = l.key;
        }
      }
      const key = `${titleKey}|${captionKey}|${w}`;
      if (key !== shown) {
        shown = key;
        callbacks.current.onScreen?.({ title, caption, w, h });
      }
      if (callbacks.current.onTime && Math.abs(v.currentTime - reported) > 0.15) {
        reported = v.currentTime;
        callbacks.current.onTime(Math.max(0, t));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [clip, layers, style, fonts]);

  return (
    <>
      <video ref={video} src={src} playsInline preload="auto" className="hidden" />
      <canvas ref={canvas} className="block aspect-[9/16] h-full w-auto rounded-lg bg-black" />
    </>
  );
}
