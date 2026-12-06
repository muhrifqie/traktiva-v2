"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Captions, Check, ChevronLeft, ChevronRight, LayoutPanelLeft, Loader2, Pause, Play, Redo2, RotateCcw, Type, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { applyLook, clipCaptions, clipStyleOf, DEFAULT_CLIP_STYLE, lookStyle, SUBTITLE_LOOKS, TITLE_LOOKS } from "@/lib/clipping/text";
import { canPreview, clock, CLIP_LAYOUTS, CLIP_RESOLUTIONS, type ClipStyle } from "@/lib/clipping/shared";
import { clamp, drawCaption, type CaptionStyle } from "@/lib/edit";
import type { Box } from "@/lib/edit";
import { loadCaptionFonts } from "@/lib/caption-fonts";
import { mediaUrl } from "@/lib/media-url";
import { setClipStyle } from "../actions";
import { ClipStage, type OnScreen, type StageHandle } from "./clip-stage";
import { Thumb } from "../parts";
import type { ClipView, WorkspaceProject } from "../types";

// "Gaya video": how this project's clips look, chosen by eye the way the YouTube editor is driven. On the left the
// choices, each shown as it really looks; on the right a monitor with a clip of the project playing live in the
// style. Every change counts at once and saves itself; text is dragged on the monitor; Ctrl+Z takes a change back.
// The hook card and the captions are drawn by the same code that draws them into the render, so the monitor is the result.

const TAB_KEY = "trk-clip-style-tab";
type Tab = "picture" | "title" | "subtitle";
const TABS: { v: Tab; label: string; icon: typeof Type }[] = [
  { v: "picture", label: "Gambar", icon: LayoutPanelLeft },
  { v: "title", label: "Kartu judul", icon: Type },
  { v: "subtitle", label: "Subtitle", icon: Captions },
];
const FOCUS = [
  { focus: 5, label: "Kiri" },
  { focus: 50, label: "Tengah" },
  { focus: 95, label: "Kanan" },
];
/** Monitor backdrop: dark squares, like an editor canvas. */
const CHECKER: React.CSSProperties = {
  backgroundColor: "#16110e",
  backgroundImage: "conic-gradient(#2a211c 25%, transparent 0 50%, #2a211c 0 75%, transparent 0)",
  backgroundSize: "24px 24px",
};
const LIMIT = { x: [0.03, 0.97], y: [0.03, 0.97], size: [0.015, 0.4] } as const;

type History = { past: ClipStyle[]; future: ClipStyle[]; at: number };
/** One undo step per change; changes within 0.6 s (a drag, a slider) count as one. */
function remember(h: History, current: ClipStyle) {
  if (Date.now() - h.at > 600) h.past = [...h.past.slice(-49), current];
  h.at = Date.now();
  h.future = [];
}

let fonts: Promise<void> | null = null;
const fontsReady = () => (fonts ??= loadCaptionFonts().catch(() => {}));

const chip = "flex h-8 items-center rounded-lg border px-3 text-xs font-medium disabled:opacity-50";
const chipOn = "border-primary/50 bg-primary/10 text-brand-light";
const chipOff = "bg-background text-muted-foreground hover:text-foreground";
const iconBtn = "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35";

/** A look drawn with the clip's own words (not a picture of it: the drawing itself). */
function Swatch({ style, text }: { style: CaptionStyle; text: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(0);
  useEffect(() => {
    void fontsReady().then(() => setReady(1));
  }, []);
  useEffect(() => {
    const c = ref.current;
    if (!c || !ready) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    drawCaption(ctx, c.width, c.height, text || "Contoh", { ...style, x: 0.5, y: 0.5, size: clamp(style.size * 2.6, 0.1, 0.2), karaoke: false }, { top: 0.05, bottom: 0.05, left: 0.04, right: 0.04 });
  }, [style, text, ready]);
  return <canvas ref={ref} width={220} height={116} className="aspect-[55/29] w-full rounded-lg bg-[linear-gradient(135deg,#5b6b7a,#2a3440)]" />;
}

function Tile({ on, onPick, label, title, children }: { on: boolean; onPick: () => void; label: string; title?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      title={title}
      onClick={onPick}
      className={`min-w-0 rounded-xl border p-1.5 text-left transition-colors ${on ? "border-primary bg-primary/8" : "bg-background hover:bg-accent/60"}`}
    >
      {children}
      <span className={`mt-1 block truncate text-[11px] ${on ? "font-medium text-foreground" : "text-muted-foreground"}`}>{label}</span>
    </button>
  );
}

function Switch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-muted-foreground/30"}`}>
      <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

function Slider({ value, min, max, step, label, onChange }: { value: number; min: number; max: number; step: number; label: string; onChange: (v: number) => void }) {
  return <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-1.5 w-full cursor-pointer accent-primary" />;
}

/**
 * The outline around a text on the monitor: drag it to move that text, drag its pink corner to change its size.
 * The change is lived through while dragging and counts as one undo step.
 */
function TextHandle({ box, frame, origin, onChange, onDone, label }: { box: Box; frame: { w: number; h: number }; origin: { x: number; y: number; size: number }; onChange: (x: number, y: number, size: number) => void; onDone: () => void; label: string }) {
  type Start = { cx: number; cy: number; kind: "move" | "size"; x: number; y: number; size: number; w: number; h: number; bw: number };
  const start = useRef<Start | null>(null);
  const [live, setLive] = useState<{ kind: "move" | "size"; text: string } | null>(null);
  const down = (e: React.PointerEvent, kind: "move" | "size") => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const r = (e.currentTarget as HTMLElement).closest("[data-stage]")!.getBoundingClientRect();
    start.current = { cx: e.clientX, cy: e.clientY, kind, x: origin.x, y: origin.y, size: origin.size, w: r.width, h: r.height, bw: (box.w / frame.w) * r.width };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    if (s.kind === "size") {
      const size = clamp(s.size * (1 + (e.clientX - s.cx) / Math.max(8, s.bw)), LIMIT.size[0], LIMIT.size[1]);
      setLive({ kind: s.kind, text: `${(size * 100).toFixed(1)}% lebar` });
      onChange(s.x, s.y, size);
    } else {
      const x = clamp(s.x + (e.clientX - s.cx) / s.w, LIMIT.x[0], LIMIT.x[1]);
      const y = clamp(s.y + (e.clientY - s.cy) / s.h, LIMIT.y[0], LIMIT.y[1]);
      setLive({ kind: s.kind, text: `${Math.round(x * 100)}% · ${Math.round(y * 100)}%` });
      onChange(x, y, s.size);
    }
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    setLive(null);
    onDone();
  };
  return (
    <div
      role="button"
      aria-label={label}
      title="Seret untuk memindah teks"
      onPointerDown={(e) => down(e, "move")}
      onPointerMove={move}
      onPointerUp={up}
      className={`absolute cursor-move touch-none rounded border-2 border-dashed select-none ${live ? "border-rose-400 bg-rose-400/10" : "border-white/70 hover:border-rose-400"}`}
      style={{ left: `${(box.x / frame.w) * 100}%`, top: `${(box.y / frame.h) * 100}%`, width: `${(box.w / frame.w) * 100}%`, height: `${(box.h / frame.h) * 100}%` }}
    >
      <span onPointerDown={(e) => down(e, "size")} onPointerMove={move} onPointerUp={up} title="Tarik untuk mengubah ukuran" className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-full border-2 border-white bg-rose-500 shadow" />
      {live && <span className="pointer-events-none absolute -top-6 left-0 rounded bg-black/75 px-1.5 py-0.5 text-[11px] whitespace-nowrap text-white tabular-nums">{live.text}</span>}
    </div>
  );
}

export function StyleDialog({ p, clips, done, onClose }: { p: WorkspaceProject; clips: ClipView[]; done: number; onClose: () => void }) {
  const router = useRouter();
  const initial = useMemo(() => clipStyleOf(p.options), [p.options]);
  const [opened] = useState(() => JSON.stringify(initial)); // the style when the monitor opened (it changes as saves land)
  const [style, setStyle] = useState(initial);
  const latest = useRef(style);
  useEffect(() => {
    latest.current = style;
  }, [style]);
  const hist = useRef<History>({ past: [], future: [], at: 0 });
  const [steps, setSteps] = useState({ past: 0, future: 0 });
  const count = () => setSteps({ past: hist.current.past.length, future: hist.current.future.length });
  const [saved, setSaved] = useState(true);
  const unsaved = useRef<ClipStyle | null>(null);

  const [tab, setTab] = useState<Tab>("picture");
  const [clipId, setClipId] = useState(() => (clips.find((c) => c.selected) ?? clips[0])?.id ?? 0);
  const [playing, setPlaying] = useState(true);
  const [at, setAt] = useState(0);
  const [screen, setScreen] = useState<OnScreen>({ title: null, caption: null, w: 1, h: 1 });
  const stage = useRef<StageHandle | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      // the last tab used (localStorage is browser-only)
      try {
        const v = localStorage.getItem(TAB_KEY) as Tab | null;
        if (v && TABS.some((x) => x.v === v)) setTab(v);
      } catch {}
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const pickTab = (v: Tab) => {
    setTab(v);
    try {
      localStorage.setItem(TAB_KEY, v);
    } catch {}
  };

  // the same clip object until the clip itself changes (a save re-renders the page with new arrays; the monitor must not restart)
  const raw = clips.find((c) => c.id === clipId) ?? clips[0];
  const [rawId, rawStart, rawEnd, rawHook, rawTitle] = [raw?.id, raw?.start, raw?.end, raw?.hook, raw?.title];
  const clip = useMemo(() => (rawId ? { id: rawId, start: rawStart ?? 0, end: rawEnd ?? 0, hook: rawHook ?? "", title: rawTitle ?? "" } : undefined), [rawId, rawStart, rawEnd, rawHook, rawTitle]);
  const index = clips.findIndex((c) => c.id === clip?.id);
  const stepClip = (d: number) => {
    if (clips.length < 2) return;
    setClipId(clips[(Math.max(index, 0) + d + clips.length) % clips.length]!.id);
    setAt(0);
  };

  const edit = (fn: (s: ClipStyle) => ClipStyle) => {
    remember(hist.current, latest.current);
    count();
    setSaved(false);
    setStyle(fn);
  };
  const undo = () => {
    const h = hist.current;
    const prev = h.past.pop();
    if (!prev) return;
    h.future.push(latest.current);
    h.at = 0;
    count();
    setSaved(false);
    setStyle(prev);
  };
  const redo = () => {
    const h = hist.current;
    const next = h.future.pop();
    if (!next) return;
    h.past.push(latest.current);
    h.at = 0;
    count();
    setSaved(false);
    setStyle(next);
  };
  const dragDone = () => {
    hist.current.at = 0; // the next change is a step of its own
  };

  const set = (patch: Partial<ClipStyle>) => edit((s) => ({ ...s, ...patch }));
  const title = (patch: Partial<ClipStyle["title"]>) => edit((s) => ({ ...s, title: { ...s.title, ...patch } }));
  const subtitle = (patch: Partial<ClipStyle["subtitle"]>) => edit((s) => ({ ...s, subtitle: { ...s.subtitle, ...patch } }));
  /** Where a text sits after the look was chosen (position and size can be dragged away from it). */
  const home = () =>
    edit((s) => {
      const t = lookStyle(TITLE_LOOKS, s.title.look), c = lookStyle(SUBTITLE_LOOKS, s.subtitle.look);
      return { ...s, title: { ...s.title, style: { ...s.title.style, x: t.x, y: t.y, size: t.size } }, subtitle: { ...s.subtitle, style: { ...s.subtitle.style, x: c.x, y: c.y, size: c.size } } };
    });

  // changes save themselves a moment after the last one
  const persist = async (s: ClipStyle) => {
    try {
      await setClipStyle(p.id, s);
      if (unsaved.current === s) unsaved.current = null;
      setSaved(true);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gaya video gagal disimpan");
    }
  };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    unsaved.current = style;
    const t = setTimeout(() => void persist(style), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saving the style of this render; `persist` only reads stable refs
  }, [style]);
  const close = () => {
    if (unsaved.current) void persist(unsaved.current); // a change made just before closing is not lost
    onClose();
  };

  // keys (ignored while typing): Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y undo and redo, Space plays, ← → change the clip
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable=true]")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === " ") {
        e.preventDefault();
        setPlaying((v) => !v);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepClip(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepClip(-1);
      }
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    // capture: the dialog stops arrow keys at the document, so a listener on window's bubble phase never hears them
    window.addEventListener("keydown", on, true);
    return () => window.removeEventListener("keydown", on, true);
  }, []);

  // the swatches show each look with the clip's own words
  const hook = clip?.hook || "Hook clip seperti ini";
  const words = style.subtitle.words;
  const captions = useMemo(() => (clip ? clipCaptions(p.cues, clip, words) : []), [p.cues, clip, words]);
  const badge: Record<Tab, boolean> = { picture: false, title: style.title.on, subtitle: style.subtitle.on };
  const scrub = (t: number) => {
    setPlaying(false);
    setAt(t);
    stage.current?.seek(t);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="gap-4 sm:max-w-5xl">
        <DialogHeader className="pr-10">
          <div className="flex flex-wrap items-center gap-3">
            <div className="min-w-0 flex-1">
              <DialogTitle>Gaya video clip</DialogTitle>
              <DialogDescription>Clip terpilih dipotong jadi video 9:16 dengan kartu judul dan subtitle seperti di monitor ini. Setiap perubahan langsung tersimpan.</DialogDescription>
            </div>
            <button type="button" disabled={!steps.past} onClick={undo} title="Urungkan (Ctrl+Z)" aria-label="Urungkan" className={iconBtn}>
              <Undo2 className="size-4" />
            </button>
            <button type="button" disabled={!steps.future} onClick={redo} title="Ulangi (Ctrl+Shift+Z)" aria-label="Ulangi" className={iconBtn}>
              <Redo2 className="size-4" />
            </button>
            <button type="button" disabled={JSON.stringify(style) === JSON.stringify(DEFAULT_CLIP_STYLE)} onClick={() => set(DEFAULT_CLIP_STYLE)} title="Kembalikan semuanya ke bawaan" aria-label="Kembalikan ke bawaan" className={iconBtn}>
              <RotateCcw className="size-4" />
            </button>
            <span className="flex w-24 items-center gap-1.5 text-[11px] text-muted-foreground" aria-live="polite">
              {saved ? <Check className="size-3 text-status-ok" /> : <Loader2 className="size-3 animate-spin" />}
              {saved ? "Tersimpan" : "Menyimpan…"}
            </span>
          </div>
          {done > 0 && JSON.stringify(style) !== opened ? <p className="text-[11px] text-muted-foreground">Clip yang sudah jadi akan dirender ulang dengan gaya baru.</p> : null}
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
            <div className="grid shrink-0 grid-cols-3 gap-1 border-b p-1.5" role="tablist" aria-label="Gaya">
              {TABS.map(({ v, label, icon: Icon }) => (
                <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => pickTab(v)} className={`relative flex h-10 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition-colors ${tab === v ? "bg-primary/10 text-brand-light" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                  <Icon className="size-3.5" />
                  {label}
                  {badge[v] && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />}
                </button>
              ))}
            </div>
            <div className="max-h-[58vh] min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              {tab === "picture" && (
                <>
                  <fieldset className="space-y-2.5">
                    <legend className="mb-2 flex w-full items-baseline gap-2">
                      <span className="text-[13px] font-semibold">Cara memotong</span>
                      <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">{CLIP_LAYOUTS.find((l) => l.id === style.layout)?.note}</span>
                    </legend>
                    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Cara memotong">
                      {CLIP_LAYOUTS.map((l) => (
                        <Tile key={l.id} label={l.label} on={style.layout === l.id} onPick={() => set({ layout: l.id })}>
                          <Thumb src={`/clip-styles/layout-${l.id}.jpg`} alt="" className="mx-auto h-36 w-full rounded-lg object-contain" />
                        </Tile>
                      ))}
                    </div>
                  </fieldset>
                  {style.layout === "crop" && (
                    <fieldset className="space-y-2.5">
                      <legend className="mb-2 flex w-full items-baseline gap-2">
                        <span className="text-[13px] font-semibold">Bagian yang terlihat</span>
                        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">Video lebar kehilangan sisi kirinya dan kanannya</span>
                      </legend>
                      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Bagian yang terlihat">
                        {FOCUS.map((f) => (
                          <Tile key={f.focus} label={f.label} on={Math.abs(style.focus - f.focus) < 25} onPick={() => set({ focus: f.focus })}>
                            <Thumb src={`/clip-styles/focus-${f.label.toLowerCase()}.jpg`} alt="" className="mx-auto h-24 w-full rounded-lg object-contain" />
                          </Tile>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <fieldset className="space-y-2.5">
                    <legend className="mb-2 text-[13px] font-semibold">Resolusi</legend>
                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Resolusi">
                      {CLIP_RESOLUTIONS.map((r) => (
                        <button key={r.id} type="button" role="radio" aria-checked={style.resolution === r.id} onClick={() => set({ resolution: r.id })} className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors ${style.resolution === r.id ? "border-primary bg-primary/8" : "bg-background hover:bg-accent/60"}`}>
                          <span className="text-xs font-medium">{r.label}</span>
                          <span className="text-[11px] text-muted-foreground">{r.note}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                </>
              )}

              {tab === "title" && (
                <>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold">Kartu judul</p>
                      <p className="truncate text-[11px] text-muted-foreground">Hook clip, di awal video</p>
                    </div>
                    <Switch on={style.title.on} onToggle={() => title({ on: !style.title.on })} label="Tampilkan kartu judul" />
                  </div>
                  {style.title.on && (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Gaya kartu judul">
                        {TITLE_LOOKS.map((l) => (
                          <Tile key={l.id} label={l.label} title={l.use} on={style.title.look === l.id} onPick={() => title(applyLook(style.title, TITLE_LOOKS, l.id))}>
                            <Swatch style={l.style} text={hook} />
                          </Tile>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">Lama tampil</span>
                        {[2, 3.5, 5].map((sec) => (
                          <button key={sec} type="button" aria-pressed={style.title.sec === sec} onClick={() => title({ sec })} className={`${chip} h-7 px-2.5 ${style.title.sec === sec ? chipOn : chipOff}`}>
                            {sec} dtk
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="w-14 shrink-0 text-[11px] text-muted-foreground">Ukuran</span>
                        <Slider label="Ukuran kartu judul" value={Math.round(style.title.style.size * 1000) / 10} min={2} max={25} step={0.2} onChange={(v) => title({ style: { ...style.title.style, size: v / 100 } })} />
                        <span className="w-11 text-right text-[11px] tabular-nums text-muted-foreground">{(style.title.style.size * 100).toFixed(1)}%</span>
                      </div>
                    </>
                  )}
                </>
              )}

              {tab === "subtitle" && (
                <>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold">Subtitle</p>
                      <p className="truncate text-[11px] text-muted-foreground">Ucapan di video</p>
                    </div>
                    <Switch on={style.subtitle.on} onToggle={() => subtitle({ on: !style.subtitle.on })} label="Tampilkan subtitle" />
                  </div>
                  {style.subtitle.on && (
                    <>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Gaya subtitle">
                        {SUBTITLE_LOOKS.map((l) => (
                          <Tile key={l.id} label={l.label} title={l.use} on={style.subtitle.look === l.id} onPick={() => subtitle(applyLook(style.subtitle, SUBTITLE_LOOKS, l.id))}>
                            <Swatch style={l.style} text={captions[1]?.text ?? captions[0]?.text ?? "Subtitle seperti ini"} />
                          </Tile>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">Kata per baris</span>
                        {[2, 3, 4].map((n) => (
                          <button key={n} type="button" aria-pressed={style.subtitle.words === n} onClick={() => subtitle({ words: n })} className={`${chip} h-7 px-2.5 ${style.subtitle.words === n ? chipOn : chipOff}`}>
                            {n}
                          </button>
                        ))}
                        <button type="button" aria-pressed={style.subtitle.style.karaoke} onClick={() => subtitle({ style: { ...style.subtitle.style, karaoke: !style.subtitle.style.karaoke } })} className={`${chip} ml-auto h-7 px-2.5 ${style.subtitle.style.karaoke ? chipOn : chipOff}`}>
                          Sorot kata yang diucapkan
                        </button>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="w-14 shrink-0 text-[11px] text-muted-foreground">Ukuran</span>
                        <Slider label="Ukuran subtitle" value={Math.round(style.subtitle.style.size * 1000) / 10} min={2} max={25} step={0.2} onChange={(v) => subtitle({ style: { ...style.subtitle.style, size: v / 100 } })} />
                        <span className="w-11 text-right text-[11px] tabular-nums text-muted-foreground">{(style.subtitle.style.size * 100).toFixed(1)}%</span>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </section>

          <section className="flex min-h-0 flex-col items-center gap-2 rounded-xl border p-3 text-white" style={CHECKER}>
            <div className="flex w-full items-center gap-1 text-xs text-white/80">
              <button type="button" onClick={() => stepClip(-1)} disabled={clips.length < 2} aria-label="Clip sebelumnya" title="Clip sebelumnya (←)" className={`${iconBtn} hover:bg-white/10 hover:text-white`}>
                <ChevronLeft className="size-4" />
              </button>
              <span className="min-w-0 flex-1 truncate text-center">
                {clip?.title ?? "Belum ada clip"}
                {index >= 0 && <span className="ml-1.5 text-white/45">({index + 1}/{clips.length})</span>}
              </span>
              <button type="button" onClick={() => stepClip(1)} disabled={clips.length < 2} aria-label="Clip berikutnya" title="Clip berikutnya (→)" className={`${iconBtn} hover:bg-white/10 hover:text-white`}>
                <ChevronRight className="size-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center">
              {canPreview(p.source) && clip ? (
                <div data-stage className="relative h-[50vh] touch-none select-none">
                  <ClipStage ref={stage} src={mediaUrl(p.source)} clip={clip} cues={p.cues} style={style} platform={p.options.platforms[0]} playing={playing} onScreen={setScreen} onTime={setAt} />
                  {screen.title && (
                    <TextHandle
                      box={screen.title}
                      frame={screen}
                      origin={{ x: style.title.style.x, y: style.title.style.y, size: style.title.style.size }}
                      onChange={(x, y, size) => title({ style: { ...style.title.style, x, y, size } })}
                      onDone={dragDone}
                      label="Kartu judul"
                    />
                  )}
                  {screen.caption && (
                    <TextHandle
                      box={screen.caption}
                      frame={screen}
                      origin={{ x: style.subtitle.style.x, y: style.subtitle.style.y, size: style.subtitle.style.size }}
                      onChange={(x, y, size) => subtitle({ style: { ...style.subtitle.style, x, y, size } })}
                      onDone={dragDone}
                      label="Subtitle"
                    />
                  )}
                </div>
              ) : (
                <div className="grid h-[50vh] aspect-[9/16] place-items-center rounded-lg border border-dashed p-4 text-center text-xs text-white/70">{clip ? "Video sumber ini belum bisa diputar di sini." : "Tambahkan kandidat clip dulu untuk melihat pratinjunya."}</div>
              )}
            </div>
            <div className="flex w-full max-w-xs items-center gap-2 text-xs text-white/80">
              <button type="button" disabled={!clip} onClick={() => setPlaying((v) => !v)} aria-label={playing ? "Jeda" : "Putar"} title="Putar / jeda (Spasi)" className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-black hover:bg-white/85 disabled:opacity-40">
                {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5 fill-current" />}
              </button>
              <span className="w-8 tabular-nums">{clock(at)}</span>
              <input type="range" aria-label="Waktu clip" min={0} max={Math.max(0.1, (clip?.end ?? 0) - (clip?.start ?? 0))} step={0.05} value={Math.min(at, Math.max(0.1, (clip?.end ?? 0) - (clip?.start ?? 0)))} onChange={(e) => scrub(Number(e.target.value))} className="h-1 flex-1 cursor-pointer accent-rose-500" />
              <span className="w-8 text-right tabular-nums">{clock((clip?.end ?? 0) - (clip?.start ?? 0))}</span>
            </div>
            <p className="text-center text-[11px] leading-relaxed text-white/55">
              {screen.title || screen.caption ? (
                <>
                  Seret teks di layar untuk memindah, titik merah muda untuk mengubah ukuran.{" "}
                  <button type="button" onClick={home} className="underline underline-offset-2 hover:text-white">
                    Kembalikan posisi
                  </button>
                </>
              ) : (
                "Inilah hasil render clip ini; setiap perubahan terlihat di sini."
              )}
              <span className="block">Spasi putar/jeda · ← → ganti clip · Ctrl+Z urungkan</span>
            </p>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
