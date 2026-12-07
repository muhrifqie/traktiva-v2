"use client";

import { useEffect, useState } from "react";
import { CircleAlert, Link2, Loader2, Scissors, TriangleAlert } from "lucide-react";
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
export function LinkPreview({ url, minSec, maxClips, onMeta, onLanguage, onAbout }: { url: string; minSec: number; maxClips: number; onMeta: (meta: LinkMeta | null) => void; onLanguage: (code: string | null) => void; onAbout: (text: string) => void }) {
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
          onAbout(details?.description ?? "");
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

  const box = "flex min-h-28 items-center justify-center gap-3 rounded-xl border border-dashed px-6 py-5 text-left";
  if (!id)
    return (
      <div className={box}>
        <Link2 className="size-6 shrink-0 text-muted-foreground" />
        <span className="space-y-0.5">
          <span className="block text-sm font-medium">Tempel link YouTube di atas</span>
          <span className="block text-xs text-muted-foreground">Judul, channel, durasi, dan perkiraan jumlah clip muncul di sini.</span>
        </span>
      </div>
    );
  if (state.for !== id || state.status === "loading")
    return (
      <div className={box}>
        <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" />
        <span className="text-sm text-muted-foreground">Membaca link…</span>
      </div>
    );
  if (state.status === "error")
    return (
      <div className={`${box} border-solid border-destructive/30 bg-destructive/5`}>
        <CircleAlert className="size-5 shrink-0 text-destructive" />
        <span className="text-sm font-medium">{state.message}</span>
      </div>
    );

  const d = state.details;
  const duration = d?.duration ?? null;
  const clips = duration ? Math.min(maxClips, Math.floor(duration / minSec)) : null; // what the video can give at this clip length
  const tooShort = duration != null && clips === 0;
  const uploaded = d?.uploadedAt ? new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${d.uploadedAt}T00:00:00Z`)) : null;

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-background/40 p-3 sm:flex-row">
      <div className="relative w-full shrink-0 overflow-hidden rounded-lg bg-black sm:w-72">
        {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own thumbnail, shown straight from YouTube */}
        <img
          src={state.thumb}
          alt=""
          onError={(e) => (e.currentTarget.src = state.thumb.replace("maxresdefault", "hqdefault"))} // not every video has the sharp one
          className="aspect-video w-full object-cover"
        />
        <span className="absolute right-1.5 bottom-1.5 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-white">{duration ? clock(duration) : "…"}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="line-clamp-2 text-[15px] leading-snug font-semibold">{state.title}</p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {state.channel ? <span className="truncate font-medium text-foreground/80">{state.channel}</span> : null}
          {d?.views != null ? <span>· {compact(d.views)}x ditonton</span> : null}
          {uploaded ? <span>· {uploaded}</span> : null}
        </p>
        {d?.description ? <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{d.description}</p> : null}
        <div className="mt-auto pt-1">
          {duration ? (
            tooShort ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/10 px-2 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                <TriangleAlert className="size-3.5" /> Terlalu pendek untuk clip {minSec}+ detik
              </span>
            ) : (
              <span className="inline-flex flex-wrap items-center gap-x-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs text-brand-light">
                <Scissors className="size-3.5" /> <span className="font-medium">Hingga {clips} clip</span> dari {lengthLabel(duration)} video · transkrip ±{Math.max(1, Math.round(duration / 120))} mnt
              </span>
            )
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Menghitung durasi…
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
