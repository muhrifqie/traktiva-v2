"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, Plus, ScanLine } from "lucide-react";
import { clock } from "@/lib/clipping/shared";

// The source video and the tools to cut a clip out of it by hand: player, a timeline to scrub and drag the marks
// on, and keys for everything, so a clip is a few keystrokes: I (start) … O (end) … Enter.

export type Span = { start: number; end: number }; // seconds in the source; a zero-length span means "nothing marked"

/** "Awal" at `t`: the end stays when it is still ahead of t, otherwise the span starts over at t. */
export const withStart = ({ end }: Span, t: number): Span => ({ start: t, end: end > t + 1 ? end : t });
/** "Akhir" at `t`: the start stays when t is still ahead of it. */
export const withEnd = ({ start }: Span, t: number): Span => ({ start: t > start + 1 ? start : t, end: t });

export type Player = ReturnType<typeof usePlayer>;

export function usePlayer() {
  const video = useRef<HTMLVideoElement | null>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const seek = (t: number) => {
    const v = video.current;
    if (v && Number.isFinite(t)) v.currentTime = Math.max(0, t);
  };
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  };
  return { video, now, setNow, playing, setPlaying, seek, toggle };
}

/** Mouse-down on a toolbar button would leave it focused, and Space would then press that button instead of pausing. */
const noFocus = (e: MouseEvent) => e.preventDefault();

const tool = "flex h-8 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-accent disabled:opacity-50";
const marked = "border-primary/50 bg-primary/10 text-brand-light";
const kbd = "hidden rounded border bg-muted px-1 py-px font-mono text-[10px] text-muted-foreground 2xl:inline";

function Timeline({
  duration,
  now,
  span,
  clips,
  onSeek,
  onMark,
}: {
  duration: number;
  now: number;
  span: Span;
  clips: (Span & { id: number; origin: string; selected: boolean })[];
  onSeek: (t: number) => void;
  onMark: (span: Span) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const has = span.end - span.start >= 1;
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / duration) * 100))}%`;
  const handle = "absolute top-0 z-10 h-8 w-3 -translate-x-1/2 cursor-ew-resize touch-none";

  return (
    <div className="space-y-1">
      <div
        ref={ref}
        role="slider"
        aria-label="Posisi video"
        title="Klik atau geser untuk melompat"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(now)}
        // press anywhere to jump, keep pressing to scrub
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          onSeek(((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.getBoundingClientRect().width) * duration);
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          onSeek(((e.clientX - e.currentTarget.getBoundingClientRect().left) / e.currentTarget.getBoundingClientRect().width) * duration);
        }}
        className="relative h-8 cursor-crosshair select-none touch-none"
      >
        <div className="absolute inset-x-0 top-2.5 h-3 overflow-hidden rounded-full bg-foreground/12">
          {clips.map((c) => (
            <div
              key={c.id}
              className={`absolute top-0 h-full ${c.origin === "ai" ? "bg-brand-light" : "bg-primary"} ${c.selected ? "" : "opacity-35"}`}
              style={{ left: pct(c.start), width: pct(c.end - c.start) }}
            />
          ))}
        </div>
        {has ? (
          <>
            <div className="pointer-events-none absolute top-1.5 h-4 rounded-sm border-x-2 border-foreground bg-foreground/15" style={{ left: pct(span.start), width: pct(span.end - span.start) }} />
            {/* a mark's handle drags that end of the span */}
            <div
              aria-hidden
              className={handle}
              style={{ left: pct(span.start) }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                e.stopPropagation();
                const box = ref.current!.getBoundingClientRect();
                onMark(withStart(span, Math.min(((e.clientX - box.left) / box.width) * duration, span.end - 1)));
              }}
            />
            <div
              aria-hidden
              className={handle}
              style={{ left: pct(span.end) }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                e.stopPropagation();
                const box = ref.current!.getBoundingClientRect();
                onMark(withEnd(span, Math.max(((e.clientX - box.left) / box.width) * duration, span.start + 1)));
              }}
            />
          </>
        ) : null}
        <div className="pointer-events-none absolute top-0 h-8 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: pct(now) }} />
      </div>
      <div className="flex justify-between font-mono text-[10px] tabular-nums text-muted-foreground">
        <span>0:00</span>
        <span className="text-foreground">{has ? `${clock(now)} · terpilih ${clock(span.start)}–${clock(span.end)} (${Math.round(span.end - span.start)} dtk)` : clock(now)}</span>
        <span>{clock(duration)}</span>
      </div>
    </div>
  );
}

export function SourcePlayer({
  player,
  src,
  poster,
  duration,
  clips,
  span,
  busy,
  onMark,
  onAdd,
}: {
  player: Player;
  src: string;
  poster?: string;
  duration: number | null;
  clips: (Span & { id: number; origin: string; selected: boolean })[];
  span: Span;
  busy: boolean;
  onMark: (span: Span) => void;
  onAdd: () => void;
}) {
  const { video, now } = player;
  const ready = span.end - span.start >= 1;
  const stopAt = useRef<number | null>(null); // "Putar cuplikan" pauses when the video passes this

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]")) return;
      const onButton = !!el?.closest("button, a");
      const t = video.current?.currentTime ?? 0;
      const step = e.shiftKey ? 1 : 5;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        player.seek(t + (e.key === "ArrowLeft" ? -step : step));
      } else if (e.key === " ") {
        if (!onButton) {
          e.preventDefault();
          player.toggle();
        }
      } else if (e.key === "i" || e.key === "I") onMark(withStart(span, t));
      else if (e.key === "o" || e.key === "O") onMark(withEnd(span, t));
      else if (e.key === "Enter" && ready && !onButton) {
        e.preventDefault();
        video.current?.pause();
        onAdd();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* the picture in its box: as wide as the column below xl; from xl up as tall as the room it is given, and 16:9 wide to match (so there are no bars) */}
      <div className="relative aspect-video max-h-[46vh] w-full shrink-0 overflow-hidden rounded-xl bg-black xl:max-h-none xl:min-h-0 xl:w-auto xl:max-w-full xl:flex-1 xl:self-center">
        <video
          ref={video}
          src={`${src}#t=0.1`}
          poster={poster}
          onClick={player.toggle}
          onTimeUpdate={(e) => {
            const t = e.currentTarget.currentTime;
            player.setNow(t);
            if (stopAt.current != null && t >= stopAt.current) {
              stopAt.current = null;
              e.currentTarget.pause();
            }
          }}
          onPlay={() => player.setPlaying(true)}
          onPause={() => player.setPlaying(false)}
          className="absolute inset-0 size-full cursor-pointer object-contain"
        />
      </div>

      {duration ? <Timeline duration={duration} now={now} span={span} clips={clips} onSeek={player.seek} onMark={onMark} /> : null}

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onMouseDown={noFocus} onClick={() => player.seek(now - 5)} aria-label="Mundur 5 detik" title="Mundur 5 detik (←)" className={`${tool} px-2`}>
          <ChevronLeft className="size-4" />
        </button>
        <button type="button" onMouseDown={noFocus} onClick={player.toggle} aria-label={player.playing ? "Jeda" : "Putar"} title="Putar / jeda (Spasi)" className={`${tool} px-2`}>
          {player.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <button type="button" onMouseDown={noFocus} onClick={() => player.seek(now + 5)} aria-label="Maju 5 detik" title="Maju 5 detik (→)" className={`${tool} px-2`}>
          <ChevronRight className="size-4" />
        </button>
        <span className="hidden px-1.5 font-mono text-xs tabular-nums text-muted-foreground 2xl:inline">
          {clock(now)}
          {duration ? ` / ${clock(duration)}` : ""}
        </span>
        <button
          type="button"
          disabled={!ready}
          onMouseDown={noFocus}
          onClick={() => {
            stopAt.current = span.end;
            if (video.current) video.current.currentTime = span.start;
            void video.current?.play().catch(() => {});
          }}
          title="Putar bagian yang ditandai"
          aria-label="Putar bagian yang ditandai"
          className={`${tool} px-2 disabled:opacity-40`}
        >
          <Play className="size-3.5" />
        </button>
        <span className="ml-auto" />
        <button
          type="button"
          onMouseDown={noFocus}
          onClick={() => onMark(withStart(span, video.current?.currentTime ?? 0))}
          title="Tandai awal clip di posisi sekarang (I)"
          className={`${tool} ${ready ? marked : ""}`}
        >
          <ScanLine className="size-3.5" /> Awal <kbd className={kbd}>I</kbd>
        </button>
        <button type="button" onMouseDown={noFocus} onClick={() => onMark(withEnd(span, video.current?.currentTime ?? 0))} title="Tandai akhir clip di posisi sekarang (O)" className={`${tool} ${ready ? marked : ""}`}>
          <ScanLine className="size-3.5 -scale-x-100" /> Akhir <kbd className={kbd}>O</kbd>
        </button>
        <button
          type="button"
          disabled={!ready || busy}
          onMouseDown={noFocus}
          onClick={() => {
            video.current?.pause();
            onAdd();
          }}
          title="Tambahkan bagian yang ditandai ke kandidat (Enter)"
          className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {busy ? <Plus className="size-3.5 animate-pulse" /> : <Plus className="size-3.5" />} Tambah clip <kbd className={`${kbd} border-white/30 bg-white/15 text-white`}>Enter</kbd>
        </button>
      </div>
    </div>
  );
}
