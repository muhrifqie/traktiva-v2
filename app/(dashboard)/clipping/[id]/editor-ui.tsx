"use client";

import { useEffect, useRef, useState } from "react";
import { loadCaptionFonts } from "@/lib/caption-fonts";
import { clamp, drawCaption, type Box, type CaptionStyle } from "@/lib/edit";
import { PIC_ZOOM, type ClipPicture } from "@/lib/clipping/shared";

// The pieces of the clip editor: look swatches, tiles, switches, and the handles laid over the monitor to move and
// size what is on it directly (the picture, the hook card, the captions), the way the YouTube editor is driven.

/** Monitor backdrop: dark squares, like an editor canvas. */
export const CHECKER: React.CSSProperties = {
  backgroundColor: "#16110e",
  backgroundImage: "conic-gradient(#2a211c 25%, transparent 0 50%, #2a211c 0 75%, transparent 0)",
  backgroundSize: "24px 24px",
};
const LIMIT = { x: [0.03, 0.97], y: [0.03, 0.97], size: [0.015, 0.4] } as const;

let fonts: Promise<void> | null = null;
const fontsReady = () => (fonts ??= loadCaptionFonts().catch(() => {}));

export const chip = "flex h-8 items-center rounded-lg border px-3 text-xs font-medium disabled:opacity-50";
export const chipOn = "border-primary/50 bg-primary/10 text-brand-light";
export const chipOff = "bg-background text-muted-foreground hover:text-foreground";

/** A look drawn with the clip's own words (not a picture of it: the drawing itself). */
export function Swatch({ style, text }: { style: CaptionStyle; text: string }) {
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

export function Tile({ on, onPick, label, title, children }: { on: boolean; onPick: () => void; label: string; title?: string; children: React.ReactNode }) {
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

export function Switch({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${on ? "bg-primary" : "bg-muted-foreground/30"}`}>
      <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-[left] ${on ? "left-[18px]" : "left-0.5"}`} />
    </button>
  );
}

/** A labelled slider with its value. */
export function Slider({ value, min, max, step, label, shown, onChange }: { value: number; min: number; max: number; step: number; label: string; shown: string; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-16 shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="h-1.5 w-full cursor-pointer accent-primary" />
      <span className="w-12 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{shown}</span>
    </div>
  );
}

/** A titled block of the properties panel. */
export function Group({ title, note, children, action }: { title: string; note?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-[13px] font-semibold">{title}</h3>
          {note ? <p className="text-[11px] leading-snug text-muted-foreground">{note}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const pctBox = (box: Box, frame: { w: number; h: number }): React.CSSProperties => ({
  left: `${(box.x / frame.w) * 100}%`,
  top: `${(box.y / frame.h) * 100}%`,
  width: `${(box.w / frame.w) * 100}%`,
  height: `${(box.h / frame.h) * 100}%`,
});

const Readout = ({ text }: { text: string }) => <span className="pointer-events-none absolute -top-6 left-0 z-20 rounded bg-black/75 px-1.5 py-0.5 text-[11px] whitespace-nowrap text-white tabular-nums">{text}</span>;

/**
 * The outline around a text on the monitor: drag it to move that text, drag its pink corner to change its size.
 * The change is lived through while dragging and counts as one undo step.
 */
export function TextHandle({ box, frame, origin, active, onSelect, onChange, onDone, label }: { box: Box; frame: { w: number; h: number }; origin: { x: number; y: number; size: number }; active: boolean; onSelect: () => void; onChange: (x: number, y: number, size: number) => void; onDone: () => void; label: string }) {
  type Start = { cx: number; cy: number; kind: "move" | "size"; x: number; y: number; size: number; w: number; h: number; bw: number };
  const start = useRef<Start | null>(null);
  const [live, setLive] = useState<string | null>(null);
  const down = (e: React.PointerEvent, kind: "move" | "size") => {
    e.stopPropagation();
    onSelect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const r = (e.currentTarget as HTMLElement).closest("[data-stage]")!.getBoundingClientRect();
    start.current = { cx: e.clientX, cy: e.clientY, kind, x: origin.x, y: origin.y, size: origin.size, w: r.width, h: r.height, bw: (box.w / frame.w) * r.width };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    if (s.kind === "size") {
      const size = clamp(s.size * (1 + (e.clientX - s.cx) / Math.max(8, s.bw)), LIMIT.size[0], LIMIT.size[1]);
      setLive(`${(size * 100).toFixed(1)}% lebar`);
      onChange(s.x, s.y, size);
    } else {
      const x = clamp(s.x + (e.clientX - s.cx) / s.w, LIMIT.x[0], LIMIT.x[1]);
      const y = clamp(s.y + (e.clientY - s.cy) / s.h, LIMIT.y[0], LIMIT.y[1]);
      setLive(`${Math.round(x * 100)}% · ${Math.round(y * 100)}%`);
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
      title={`${label}: seret untuk memindah`}
      onPointerDown={(e) => down(e, "move")}
      onPointerMove={move}
      onPointerUp={up}
      className={`absolute z-10 cursor-move touch-none rounded border-2 select-none ${live || active ? "border-rose-400 bg-rose-400/10" : "border-dashed border-white/60 hover:border-rose-400"}`}
      style={pctBox(box, frame)}
    >
      <span onPointerDown={(e) => down(e, "size")} onPointerMove={move} onPointerUp={up} title="Tarik untuk mengubah ukuran" className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-full border-2 border-white bg-rose-500 shadow" />
      {live && <Readout text={live} />}
    </div>
  );
}

/**
 * The picture under the text: drag anywhere on the monitor to move it, the corner (or the mouse wheel) to zoom.
 * Its outline shows where the whole picture lies, also the part outside the frame.
 */
export function PictureHandle({ box, frame, origin, active, onSelect, onChange, onDone }: { box: Box; frame: { w: number; h: number }; origin: ClipPicture; active: boolean; onSelect: () => void; onChange: (p: ClipPicture) => void; onDone: () => void }) {
  type Start = { cx: number; cy: number; kind: "move" | "zoom"; p: ClipPicture; w: number; h: number; bw: number };
  const start = useRef<Start | null>(null);
  const [live, setLive] = useState<string | null>(null);
  const wheelDone = useRef<ReturnType<typeof setTimeout> | null>(null);
  const down = (e: React.PointerEvent, kind: "move" | "zoom") => {
    e.stopPropagation();
    onSelect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const r = (e.currentTarget as HTMLElement).closest("[data-stage]")!.getBoundingClientRect();
    start.current = { cx: e.clientX, cy: e.clientY, kind, p: origin, w: r.width, h: r.height, bw: Math.min(box.w, frame.w) / frame.w * r.width };
  };
  const move = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    if (s.kind === "zoom") {
      const zoom = clamp(s.p.zoom * (1 + (e.clientX - s.cx) / Math.max(24, s.bw)), PIC_ZOOM[0], PIC_ZOOM[1]);
      setLive(`${Math.round(zoom * 100)}%`);
      onChange({ ...s.p, zoom });
    } else {
      const x = clamp(s.p.x + (e.clientX - s.cx) / s.w, -0.5, 1.5);
      const y = clamp(s.p.y + (e.clientY - s.cy) / s.h, -0.5, 1.5);
      setLive(`${Math.round(x * 100)}% · ${Math.round(y * 100)}%`);
      onChange({ ...s.p, x, y });
    }
  };
  const up = () => {
    if (!start.current) return;
    start.current = null;
    setLive(null);
    onDone();
  };
  // the corner sits on the part of the picture that is inside the frame, so it can always be reached
  const corner = { x: Math.min(box.x + box.w, frame.w), y: Math.min(box.y + box.h, frame.h) };
  return (
    <div
      className="absolute inset-0 cursor-grab touch-none select-none active:cursor-grabbing"
      title="Seret untuk menggeser video, gulir mouse untuk zoom"
      onPointerDown={(e) => down(e, "move")}
      onPointerMove={move}
      onPointerUp={up}
      onWheel={(e) => {
        onSelect();
        const zoom = clamp(origin.zoom * Math.exp(-e.deltaY * 0.0012), PIC_ZOOM[0], PIC_ZOOM[1]);
        setLive(`${Math.round(zoom * 100)}%`);
        onChange({ ...origin, zoom });
        if (wheelDone.current) clearTimeout(wheelDone.current);
        wheelDone.current = setTimeout(() => (setLive(null), onDone()), 500);
      }}
    >
      <div className={`pointer-events-none absolute border-2 ${active || live ? "border-sky-400" : "border-transparent"}`} style={pctBox(box, frame)} />
      {active ? (
        <span
          onPointerDown={(e) => down(e, "zoom")}
          onPointerMove={move}
          onPointerUp={up}
          title="Tarik untuk zoom"
          className="absolute size-4 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize rounded-full border-2 border-white bg-sky-500 shadow"
          style={{ left: `${(corner.x / frame.w) * 100}%`, top: `${(corner.y / frame.h) * 100}%` }}
        />
      ) : null}
      {live && <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/75 px-1.5 py-0.5 text-[11px] text-white tabular-nums">{live}</span>}
    </div>
  );
}
