"use client";

import { useRef, useState } from "react";
import { Captions, Film, Image as ImageIcon, Layers, Type, Volume2 } from "lucide-react";
import { clipTimeline, clock, type ClipBroll, type ClipPart } from "@/lib/clipping/shared";
import type { Cue } from "@/lib/clipping/srt";

// The clip editor's timeline, CapCut-like, in the finished clip's own time: the A-roll parts one after another (an
// end trims its part, the middle slides which moment of the video it shows), the sound under them in the colours of
// the parts it comes from (a J- or L-cut shows as the sound switching before or after the picture), the B-roll
// laid over them, the hook card (its end sets how long it shows), the captions and the playhead. Trimmed ends snap to
// where a transcript line starts or stops, so a cut lands between words.

const SNAP = 0.35; // seconds
const MIN_LEN = 1;
const PART_COLORS = ["bg-primary/30 border-primary", "bg-violet-500/30 border-violet-400", "bg-amber-500/30 border-amber-400", "bg-sky-500/30 border-sky-400", "bg-rose-500/30 border-rose-400"];
const SOUND_COLORS = ["bg-primary/70", "bg-violet-400/80", "bg-amber-400/80", "bg-sky-400/80", "bg-rose-400/80"];

type Drag =
  | { kind: "seek" }
  | { kind: "start" | "end" | "slide"; part: number; x: number; parts: ClipPart[] }
  | { kind: "bmove" | "bend"; id: string; x: number; list: ClipBroll[] }
  | { kind: "title"; x: number; sec: number };

const tick = (len: number) => [1, 2, 5, 10, 15, 30, 60].find((s) => len / s <= 12) ?? 120;

export function ClipTimeline({
  duration,
  parts,
  broll,
  cues,
  titleSec,
  captions,
  at,
  selected,
  onSeek,
  onParts,
  onBroll,
  onSelect,
  onTitleSec,
  onDone,
}: {
  duration: number;
  parts: ClipPart[]; // the clip's own span first
  broll: ClipBroll[];
  cues: Cue[];
  titleSec: number | null; // null: the hook card is off
  captions: { start: number; end: number; text: string }[]; // in the clip's own time
  at: number; // playhead, in the clip's own time
  selected: string | null; // the selected B-roll
  onSeek: (sec: number) => void;
  onParts: (parts: ClipPart[]) => void;
  onBroll: (list: ClipBroll[]) => void;
  onSelect: (what: { broll: string } | { part: number }) => void;
  onTitleSec: (sec: number) => void;
  onDone: () => void;
}) {
  const area = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const tl = clipTimeline({ start: parts[0].start, end: parts[0].end, edit: { parts: parts.slice(1) } });
  // the scale stays put while dragging, so a trimmed part does not run away under the mouse
  const [frozen, setFrozen] = useState<number | null>(null);
  const span = Math.max(1, frozen ?? tl.length);
  const pct = (t: number) => `${(t / span) * 100}%`;
  const secAt = (clientX: number) => {
    const r = area.current!.getBoundingClientRect();
    return ((clientX - r.left) / r.width) * span;
  };
  const snap = (t: number) => {
    let best = t, gap = SNAP;
    for (const c of cues)
      for (const b of [c.start, c.end])
        if (Math.abs(b - t) < gap) {
          gap = Math.abs(b - t);
          best = b;
        }
    return Math.round(best * 100) / 100;
  };
  const max = duration || Infinity;

  const down = (e: React.PointerEvent, d: Drag) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setFrozen(tl.length);
    drag.current = d;
    if (d.kind === "seek") onSeek(Math.min(tl.length, Math.max(0, secAt(e.clientX))));
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === "seek") return onSeek(Math.min(tl.length, Math.max(0, secAt(e.clientX))));
    const dt = secAt(e.clientX) - secAt(d.x);
    if (d.kind === "title") return onTitleSec(Math.min(tl.length, Math.max(0.5, Math.round((d.sec + dt) * 10) / 10)));
    if (d.kind === "bmove" || d.kind === "bend") {
      const total = tl.length;
      return onBroll(
        d.list.map((r) => {
          if (r.id !== d.id) return r;
          if (d.kind === "bend") return { ...r, dur: Math.round(Math.min(total - r.at, Math.max(0.5, r.dur + dt)) * 10) / 10 };
          return { ...r, at: Math.round(Math.min(total - r.dur, Math.max(0, r.at + dt)) * 10) / 10 };
        }),
      );
    }
    if (d.kind !== "start" && d.kind !== "end" && d.kind !== "slide") return;
    const p = d.parts[d.part];
    const next =
      d.kind === "start"
        ? { ...p, start: Math.max(0, Math.min(snap(p.start + dt), p.end - MIN_LEN)) }
        : d.kind === "end"
          ? { ...p, end: Math.min(max, Math.max(snap(p.end + dt), p.start + MIN_LEN)) }
          : (() => {
              const l = p.end - p.start;
              const s = Math.round(Math.max(0, Math.min(max - l, p.start + dt)) * 100) / 100;
              return { ...p, start: s, end: Math.round((s + l) * 100) / 100 };
            })();
    onParts(d.parts.map((x, i) => (i === d.part ? next : x)));
  };
  const up = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setFrozen(null);
    if (d.kind !== "seek") onDone();
  };

  const step = tick(span);
  const ticks: number[] = [];
  for (let t = 0; t <= span; t += step) ticks.push(t);
  const row = "relative h-8 rounded-md bg-foreground/[0.04]";
  const label = "flex h-8 w-20 shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground";
  const handle = "absolute top-0 z-10 h-full w-2 cursor-ew-resize touch-none bg-white/85 hover:bg-white";

  return (
    <div className="space-y-1.5 select-none" onPointerMove={move} onPointerUp={up}>
      <div className="flex">
        <span className="w-20 shrink-0" />
        <div className="relative h-5 flex-1 cursor-pointer" onPointerDown={(e) => down(e, { kind: "seek" })}>
          {ticks.map((t) => (
            <span key={t} className="absolute top-0 -translate-x-1/2 font-mono text-[10px] text-muted-foreground tabular-nums" style={{ left: pct(t) }}>
              {clock(t)}
            </span>
          ))}
        </div>
      </div>

      <div className="flex">
        <div className="space-y-1.5">
          <div className={label}><Film className="size-3.5" /> A-roll</div>
          <div className={`${label} h-3`}><Volume2 className="size-3" /> Suara</div>
          <div className={label}><Layers className="size-3.5" /> B-roll</div>
          <div className={label}><Type className="size-3.5" /> Judul</div>
          <div className={label}><Captions className="size-3.5" /> Subtitle</div>
        </div>
        <div ref={area} className="relative flex-1 space-y-1.5" onPointerDown={(e) => down(e, { kind: "seek" })}>
          {/* A-roll: the parts, one after another */}
          <div className={row}>
            {tl.video.map((v, i) => (
              <div key={i} className="absolute top-0 h-full" style={{ left: pct(v.at), width: pct(v.dur) }}>
                <div
                  className={`absolute inset-0 cursor-grab overflow-hidden rounded-md border-2 active:cursor-grabbing ${PART_COLORS[i % PART_COLORS.length]}`}
                  onPointerDown={(e) => {
                    onSelect({ part: i });
                    down(e, { kind: "slide", part: i, x: e.clientX, parts });
                  }}
                  title={`Bagian ${i + 1}: ${clock(parts[i].start)}–${clock(parts[i].end)} di video asli. Seret untuk menggeser momennya.`}
                >
                  <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center truncate text-[11px] font-medium text-foreground">
                    {i + 1} · {clock(parts[i].start)}–{clock(parts[i].end)}
                  </span>
                </div>
                <span className={`${handle} left-0 rounded-l-md`} onPointerDown={(e) => down(e, { kind: "start", part: i, x: e.clientX, parts })} title="Tarik untuk memotong awal bagian ini" />
                <span className={`${handle} right-0 rounded-r-md`} onPointerDown={(e) => down(e, { kind: "end", part: i, x: e.clientX, parts })} title="Tarik untuk memotong akhir bagian ini" />
                {i > 0 && parts[i].join.kind !== "cut" ? (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onSelect({ part: i })}
                    title={`${parts[i].join.kind === "j" ? "J-cut" : "L-cut"} ${parts[i].join.sec} dtk`}
                    className="absolute -top-2 left-0 z-20 -translate-x-1/2 rounded bg-foreground px-1 text-[9px] font-bold text-background"
                  >
                    {parts[i].join.kind.toUpperCase()}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {/* the sound: which part is heard when (shifted from the picture at a J/L-cut) */}
          <div className="relative h-3 overflow-hidden rounded-sm bg-foreground/[0.04]">
            {tl.audio.map((a, i) => (
              <span key={i} className={`absolute inset-y-0.5 rounded-sm ${SOUND_COLORS[i % SOUND_COLORS.length]}`} style={{ left: pct(a.at), width: pct(a.dur) }} />
            ))}
          </div>
          {/* B-roll over the picture */}
          <div className={row}>
            {broll.map((r, i) => (
              <div
                key={r.id}
                className={`absolute top-0 h-full cursor-grab overflow-hidden rounded-md border-2 bg-emerald-500/30 active:cursor-grabbing ${selected === r.id ? "border-white" : "border-emerald-400"}`}
                style={{ left: pct(r.at), width: pct(r.dur) }}
                onPointerDown={(e) => {
                  onSelect({ broll: r.id });
                  down(e, { kind: "bmove", id: r.id, x: e.clientX, list: broll });
                }}
                title="Seret untuk memindah B-roll"
              >
                <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center gap-1 truncate text-[11px] text-foreground">
                  {r.image ? <ImageIcon className="size-3" /> : <Film className="size-3" />} B-roll {i + 1}
                </span>
                <span className={`${handle} right-0 w-1.5 rounded-r-sm`} onPointerDown={(e) => down(e, { kind: "bend", id: r.id, x: e.clientX, list: broll })} title="Tarik untuk mengatur lamanya" />
              </div>
            ))}
            {!broll.length ? <span className="absolute inset-0 flex items-center px-2 text-[11px] text-muted-foreground/70">Belum ada B-roll · tambah di tab Susun</span> : null}
          </div>
          <div className={row}>
            {titleSec != null ? (
              <div className="absolute top-0 h-full rounded-md bg-amber-500/30 ring-1 ring-amber-500/60" style={{ left: 0, width: pct(Math.min(titleSec, tl.length)) }}>
                <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-[11px] whitespace-nowrap text-foreground">{titleSec} dtk</span>
                <span className="absolute top-0 right-0 h-full w-2 cursor-ew-resize touch-none rounded-r-md bg-amber-400" onPointerDown={(e) => down(e, { kind: "title", x: e.clientX, sec: titleSec })} title="Tarik untuk mengatur lama judul tampil" />
              </div>
            ) : (
              <span className="absolute inset-0 flex items-center px-2 text-[11px] text-muted-foreground/70">Kartu judul mati</span>
            )}
          </div>
          <div className={row}>
            {captions.map((c, i) => (
              <span
                key={i}
                title={c.text}
                className="absolute top-1 bottom-1 overflow-hidden rounded-sm bg-sky-500/35 px-1 text-[10px] leading-6 whitespace-nowrap text-foreground ring-1 ring-sky-400/50"
                style={{ left: pct(c.start), width: pct(c.end - c.start) }}
              >
                {c.text}
              </span>
            ))}
            {!captions.length ? <span className="absolute inset-0 flex items-center px-2 text-[11px] text-muted-foreground/70">Subtitle mati</span> : null}
          </div>
          <div className="pointer-events-none absolute -top-7 bottom-0 z-30 w-0.5 -translate-x-1/2 bg-rose-500" style={{ left: pct(at) }}>
            <span className="absolute -top-0.5 left-1/2 size-2.5 -translate-x-1/2 rotate-45 bg-rose-500" />
          </div>
        </div>
      </div>
    </div>
  );
}
