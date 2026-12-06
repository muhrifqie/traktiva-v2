"use client";

import { useEffect, useState } from "react";
import { CircleAlert, Link2, TriangleAlert } from "lucide-react";
import { clock, lengthLabel, videoIdOf } from "@/lib/clipping/shared";
import { linkDetails, linkPreview } from "../actions";

export type LinkMeta = { title: string };

type Ready = { title: string; channel: string; thumb: string; details: Awaited<ReturnType<typeof linkDetails>> };
type State = { status: "loading" } | { status: "error"; message: string } | ({ status: "ready" } & Ready);

/** 1,2 jt / 340 rb, the way Indonesians write big numbers. */
const compact = (n: number) => new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(n);

/**
 * What the pasted link points to. Title, channel and thumbnail come at once; length, views, date, description and
 * language follow a few seconds later through the engine.
 */
export function LinkPreview({ url, minSec, maxClips, onMeta, onLanguage }: { url: string; minSec: number; maxClips: number; onMeta: (meta: LinkMeta | null) => void; onLanguage: (code: string | null) => void }) {
  // every state remembers the link it belongs to, so a new link never shows the previous video while it loads
  const [state, setState] = useState<{ for: string } & State>({ for: "", status: "loading" });
  const id = videoIdOf(url);

  useEffect(() => {
    if (!id) return;
    let current = true;
    const t = setTimeout(() => {
      linkPreview(url)
        .then(async (p) => {
          if (!current) return;
          onMeta({ title: p.title });
          setState({ for: id, status: "ready", ...p, details: null });
          const details = await linkDetails(url).catch(() => null);
          if (!current) return;
          setState((s) => (s.for === id && s.status === "ready" ? { ...s, details } : s));
          onLanguage(details?.language ?? null);
        })
        .catch((e) => {
          if (current) {
            setState({ for: id, status: "error", message: e instanceof Error ? e.message : "Link ini tidak bisa dibuka." });
            onMeta(null);
          }
        });
    }, 500); // wait for the link to settle: it may still be typed or pasted one character at a time
    return () => {
      current = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks are fresh closures every render; the link is what matters
  }, [id]);

  const empty = (
    <div className="grid flex-1 place-items-center rounded-xl border border-dashed p-10 text-center">
      <span className="space-y-1.5">
        <Link2 className="mx-auto block size-7 text-muted-foreground" />
        <span className="block text-sm font-medium">Tempel link YouTube di atas</span>
        <span className="block text-xs text-muted-foreground">Preview videonya muncul di sini: thumbnail, judul, channel, dan durasi.</span>
      </span>
    </div>
  );

  if (!id || state.for !== id || state.status === "loading") return empty;

  if (state.status === "error") {
    return (
      <div className="grid flex-1 place-items-center rounded-xl border border-destructive/30 bg-destructive/5 p-10 text-center">
        <span className="space-y-1.5">
          <CircleAlert className="mx-auto block size-7 text-destructive" />
          <span className="block text-sm font-medium">{state.message}</span>
        </span>
      </div>
    );
  }

  const d = state.details;
  const duration = d?.duration ?? null;
  const clips = duration ? Math.min(maxClips, Math.floor(duration / minSec)) : null; // what the video can give at this clip length
  const tooShort = duration != null && clips === 0;
  const uploaded = d?.uploadedAt ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${d.uploadedAt}T00:00:00Z`)) : null;

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="relative overflow-hidden rounded-xl bg-black">
        {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail, shown straight from YouTube */}
        <img
          src={state.thumb}
          alt=""
          onError={(e) => (e.currentTarget.src = state.thumb.replace("maxresdefault", "hqdefault"))} // not every video has the sharp one
          className="aspect-video w-full object-cover"
        />
        <span className="absolute right-2 bottom-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-xs tabular-nums text-white">{duration ? clock(duration) : "…"}</span>
        <span className="absolute top-2 left-2 flex items-center gap-1 rounded bg-[#ff3333] px-1.5 py-0.5 text-[10px] font-bold text-white">
          <Link2 className="size-3" /> YouTube
        </span>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="line-clamp-2 text-base leading-snug font-semibold">{state.title}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {state.channel ? <span className="truncate text-foreground/80">{state.channel}</span> : null}
          {d?.views != null ? <span>{compact(d.views)}x ditonton</span> : null}
          {uploaded ? <span>{uploaded}</span> : null}
        </p>
        {d?.description ? <p className="line-clamp-2 pt-1 text-xs leading-relaxed text-muted-foreground">{d.description}</p> : null}
      </div>

      {duration ? (
        <div className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${tooShort ? "border-amber-500/30 bg-amber-500/8" : "border-border bg-background/40"}`}>
          {tooShort ? <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300" /> : null}
          <span className="min-w-0 flex-1 space-y-0.5">
            {tooShort ? (
              <span className="block font-medium">Video ini terlalu pendek untuk dipotong jadi clip {minSec}+ detik.</span>
            ) : (
              <span className="block">
                <span className="font-medium">Hingga {clips} clip</span> dari {lengthLabel(duration)} video
              </span>
            )}
            <span className="block text-muted-foreground">Transkrip kira-kira {Math.max(1, Math.round(duration / 120))} menit di perangkat ini.</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}
