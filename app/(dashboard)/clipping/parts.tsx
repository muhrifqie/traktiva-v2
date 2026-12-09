"use client";

import { useSyncExternalStore } from "react";

// Small parts both Clipping pages use: a ticking clock for "how long has this been running", and a picture that
// falls back gracefully (YouTube's sharp thumbnail is not there for every video).

const subscribe = (on: () => void) => {
  const t = setInterval(on, 1000);
  return () => clearInterval(t);
};
const readSecond = () => Math.floor(Date.now() / 1000);

const never = () => () => {};

/** The current time in whole seconds, moving once a second while `active` (0 otherwise: an idle page does not tick). */
export const useNow = (active = true) => useSyncExternalStore(active ? subscribe : never, readSecond, () => 0);

/** 95 → "1:35", 3725 → "1:02:05". */
export const elapsed = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
};

/** A picture the app has (a MEDIA_DIR URL) or YouTube's thumbnail of a video (the sharp one when it exists). */
export function Thumb({ src, alt = "", className = "" }: { src: string; alt?: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local file or YouTube's own thumbnail, shown straight from its source
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={(e) => {
        const fallback = e.currentTarget.src.replace(/maxresdefault\.jpg$/, "hqdefault.jpg"); // not every video has the sharp one
        if (fallback !== e.currentTarget.src) e.currentTarget.src = fallback;
        else e.currentTarget.style.visibility = "hidden";
      }}
      className={className}
    />
  );
}
