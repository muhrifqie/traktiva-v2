"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, BadgeCheck, Captions, Layers, SpellCheck, Check, ChevronDown, ChevronUp, CircleAlert, Clapperboard, Copy, Crosshair, Film, Info, Loader2, Maximize, MoreHorizontal, Pause, Play, Redo2, RotateCcw, Type, Undo2, Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { applyLook, clipCaptions, clipStyleFor, DEFAULT_MARK, lookStyle, SUBTITLE_LOOKS, TITLE_LOOKS } from "@/lib/clipping/text";
import { canPreview, clipLength, clipParts, clock, CLIP_LAYOUTS, DEFAULT_BAR, PIC_ZOOM, pictureOf, type ClipBroll, type ClipEdit, type ClipPart, type ClipPreset, type ClipStyle } from "@/lib/clipping/shared";
import { mediaUrl } from "@/lib/media-url";
import type { CaptionStyle } from "@/lib/edit";
import { applyStyleToAll, fixCue, setClipEditOf, setClipGlossary, setClipOwnStyle, startStage, updateClip } from "../actions";
import { Thumb } from "../parts";
import { ClipStage, type OnScreen, type StageHandle } from "./clip-stage";
import { ClipTimeline } from "./clip-timeline";
import { CHECKER, chip, chipOff, chipOn, Group, PictureHandle, Slider, Swatch, Switch, TextHandle, Tile } from "./editor-ui";
import { drawAndRender } from "./render-client";
import { TextPanel } from "./text-panel";
import { PresetMenu } from "./preset-menu";
import { Arrange } from "./arrange-panel";
import type { ClipView, WorkspaceProject } from "../types";

// The clip editor: one clip, CapCut-like. In the middle the clip as it will be rendered, live; the picture, the hook
// card and the captions are moved and sized on it directly. Right, the properties of what is selected; below, the
// timeline (trim, how long the hook shows, the captions); left, the project's other clips. Every change counts at
// once and saves itself; Ctrl+Z takes it back. Changes here belong to this clip only, until "Terapkan ke semua clip".

type Tab = "video" | "arrange" | "title" | "subtitle" | "brand" | "info";
type Draft = { style: ClipStyle; start: number; end: number; hook: string; edit: ClipEdit };
type History = { past: Draft[]; future: Draft[]; at: number };

const TABS: { v: Tab; label: string; icon: typeof Type }[] = [
  { v: "video", label: "Video", icon: Film },
  { v: "arrange", label: "Susun", icon: Layers },
  { v: "title", label: "Judul", icon: Type },
  { v: "subtitle", label: "Subtitle", icon: Captions },
  { v: "brand", label: "Merek", icon: BadgeCheck },
  { v: "info", label: "Info", icon: Info },
];

// the editor fills the content area (sidebar and header stay): as tall as the window allows, columns that fit its width
const screen = "h-[calc(100svh-var(--titlebar-height)-var(--header-height)-var(--statusbar-height)-3rem)] min-h-[34rem] w-full min-w-0";
const btn = "flex h-8 shrink-0 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";
const iconBtn = "grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35";
const field = "h-9 w-full rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";
const fieldLabel = "block space-y-1 text-xs font-medium text-muted-foreground";

/** One undo step per change; changes within 0.6 s (a drag, a slider, typing) count as one. */
function remember(h: History, current: Draft) {
  if (Date.now() - h.at > 600) h.past = [...h.past.slice(-79), current];
  h.at = Date.now();
  h.future = [];
}

export function ClipStudio({ project: p, clips, clip: c, presets }: { project: WorkspaceProject; clips: ClipView[]; clip: ClipView; presets: ClipPreset[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft>(() => ({ style: clipStyleFor(p.options, c), start: c.start, end: c.end, hook: c.hook, edit: c.edit ?? {} }));
  const latest = useRef(draft);
  useEffect(() => {
    latest.current = draft;
  }, [draft]);
  const hist = useRef<History>({ past: [], future: [], at: 0 });
  const [steps, setSteps] = useState({ past: 0, future: 0 });
  const count = () => setSteps({ past: hist.current.past.length, future: hist.current.future.length });
  const [saved, setSaved] = useState(true);
  const savedAs = useRef({ style: JSON.stringify(draft.style), clip: JSON.stringify([c.start, c.end, c.hook]), edit: JSON.stringify(draft.edit) });
  const [info, setInfo] = useState({ title: c.title, coverTitle: c.coverTitle, caption: c.caption, tags: c.tags.join(", ") });
  // what the clip is made of can change on the server (the AI's B-roll): with nothing unsaved here, follow it
  const serverEdit = JSON.stringify(c.edit ?? {});
  const [seenEdit, setSeenEdit] = useState(serverEdit);
  if (serverEdit !== seenEdit) {
    setSeenEdit(serverEdit);
    if (saved) setDraft((d) => ({ ...d, edit: c.edit ?? {} }));
  }

  const [tab, setTab] = useState<Tab>("video");
  const [selected, setSelected] = useState<"picture" | "title" | "caption" | "mark" | null>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [onScreen, setOnScreen] = useState<OnScreen>({ title: null, caption: null, mark: null, pic: null, vw: 0, vh: 0, w: 1, h: 1 });
  const [note, setNote] = useState<string | null>(null);
  const stage = useRef<StageHandle | null>(null);

  const busy = p.status === "running";
  const index = clips.findIndex((x) => x.id === c.id);
  const style = draft.style;
  const len = clipLength(draft);
  const platform = p.options.platforms[0];

  // ---- editing, undo, saving
  const edit = (fn: (d: Draft) => Draft) => {
    remember(hist.current, latest.current);
    count();
    setSaved(false);
    setDraft(fn);
  };
  const restore = (from: Draft[], to: Draft[]) => {
    const d = from.pop();
    if (!d) return;
    to.push(latest.current);
    hist.current.at = 0;
    count();
    setSaved(false);
    setDraft(d);
  };
  const undo = () => restore(hist.current.past, hist.current.future);
  const redo = () => restore(hist.current.future, hist.current.past);
  const stepDone = () => {
    hist.current.at = 0; // the next change is a step of its own
  };
  const setStyle = (patch: Partial<ClipStyle>) => edit((d) => ({ ...d, style: { ...d.style, ...patch } }));
  const title = (patch: Partial<ClipStyle["title"]>) => edit((d) => ({ ...d, style: { ...d.style, title: { ...d.style.title, ...patch } } }));
  const subtitle = (patch: Partial<ClipStyle["subtitle"]>) => edit((d) => ({ ...d, style: { ...d.style, subtitle: { ...d.style.subtitle, ...patch } } }));
  const mark = draft.style.mark ?? DEFAULT_MARK;
  const setMark = (patch: Partial<NonNullable<ClipStyle["mark"]>>) => edit((d) => ({ ...d, style: { ...d.style, mark: { ...(d.style.mark ?? DEFAULT_MARK), ...patch } } }));
  // A-roll parts (the clip's own span first) and B-roll
  const parts = clipParts(draft);
  const setParts = (list: ClipPart[]) =>
    edit((d) => ({ ...d, start: list[0].start, end: list[0].end, edit: { ...d.edit, parts: list.slice(1).length ? list.slice(1) : undefined } }));
  const setBroll = (list: ClipBroll[]) => edit((d) => ({ ...d, edit: { ...d.edit, broll: list.length ? list : undefined } }));
  const [pickedBroll, setPickedBroll] = useState<string | null>(null);
  const bar = draft.style.bar ?? DEFAULT_BAR;
  const setBar = (patch: Partial<NonNullable<ClipStyle["bar"]>>) => edit((d) => ({ ...d, style: { ...d.style, bar: { ...(d.style.bar ?? DEFAULT_BAR), ...patch } } }));

  const fields = (d: Draft) => ({
    start: d.start,
    end: d.end,
    hook: d.hook.trim(),
    title: info.title.trim(),
    coverTitle: info.coverTitle.trim(),
    caption: info.caption.trim(),
    tags: info.tags.split(",").map((t) => t.trim()).filter(Boolean),
  });
  const persist = async (d: Draft) => {
    const s = JSON.stringify(d.style), k = JSON.stringify([d.start, d.end, d.hook]), e = JSON.stringify(d.edit);
    let wrote = false;
    try {
      if (k !== savedAs.current.clip) {
        await updateClip(c.id, fields(d));
        savedAs.current.clip = k;
        wrote = true;
      }
      if (s !== savedAs.current.style) {
        await setClipOwnStyle(c.id, d.style);
        savedAs.current.style = s;
        wrote = true;
      }
      if (e !== savedAs.current.edit) {
        await setClipEditOf(c.id, d.edit);
        savedAs.current.edit = e;
        wrote = true;
      }
      if (latest.current === d) setSaved(true);
      if (wrote) router.refresh(); // nothing saved, nothing to read again
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Perubahan gagal disimpan");
    }
  };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (busy) return;
    const t = setTimeout(() => void persist(draft), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saving the draft of this render; `persist` only reads refs and the info fields
  }, [draft]);
  const flush = async () => {
    if (!saved) await persist(latest.current);
  };
  const saveInfo = () =>
    start(async () => {
      try {
        await updateClip(c.id, fields(latest.current));
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
      }
    });

  // a running render reports through the project row
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [busy, router]);

  // ---- moving between clips, rendering
  const go = (d: number) => {
    const next = clips[index + d];
    if (!next) return;
    void flush().then(() => router.push(`/clipping/${p.id}/clip/${next.id}`));
  };
  const render = () =>
    start(async () => {
      try {
        await flush();
        const mine = { ...c, start: draft.start, end: draft.end, hook: draft.hook, style: draft.style, status: "planned" as const };
        await drawAndRender(p, clips.map((x) => (x.id === c.id ? mine : x)), setNote);
        toast.success("Render dimulai. Hasilnya muncul di tab Hasil render proyek.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal memulai render");
      } finally {
        setNote(null);
      }
    });
  const toAll = async () => {
    if (!(await confirmDialog({ title: "Terapkan ke semua clip?", description: `Gambar, kartu judul, dan subtitle dari clip ini dipakai untuk ${clips.length} clip di proyek ini. Pengaturan khusus clip lain diganti.`, confirmLabel: "Terapkan" }))) return;
    start(async () => {
      try {
        await flush();
        await applyStyleToAll(p.id, latest.current.style);
        savedAs.current.style = JSON.stringify(null);
        router.refresh();
        toast.success("Gaya clip ini dipakai untuk semua clip");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });
  };
  const useProjectStyle = () =>
    start(async () => {
      try {
        await setClipOwnStyle(c.id, null);
        const s = clipStyleFor(p.options, { style: null });
        remember(hist.current, latest.current);
        count();
        savedAs.current.style = JSON.stringify(s);
        setDraft((d) => ({ ...d, style: s }));
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });

  // ---- the monitor
  const clipNow = useMemo(() => ({ start: draft.start, end: draft.end, hook: draft.hook, title: c.title, edit: draft.edit }), [draft.start, draft.end, draft.hook, draft.edit, c.title]);
  const seek = (t: number) => {
    setAt(t);
    stage.current?.seek(t);
  };
  const pick = (what: "picture" | "title" | "caption" | "mark") => {
    setSelected(what);
    setTab(what === "picture" ? "video" : what === "title" ? "title" : what === "mark" ? "brand" : "subtitle");
  };
  const pic = pictureOf(style, onScreen.vw, onScreen.vh);
  // the transcript lines inside this clip, to fix what the transcription misheard
  const lines = useMemo(() => p.cues.map((cue, i) => ({ cue, i })).filter(({ cue }) => cue.end > draft.start && cue.start < draft.end), [p.cues, draft.start, draft.end]);
  const fixLine = (i: number, text: string) =>
    start(async () => {
      try {
        await fixCue(p.id, i, text);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal menyimpan teks");
      }
    });
  const [glossary, setGlossary] = useState(p.options.glossary ?? "");
  const saveGlossary = () => {
    if (glossary.trim() === (p.options.glossary ?? "").trim()) return;
    start(async () => {
      try {
        await setClipGlossary(p.id, glossary);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
      }
    });
  };
  const correct = async () => {
    if (!(await confirmDialog({ title: "Koreksi semua subtitle dengan AI?", description: "AI membetulkan nama, istilah, ejaan, dan tanda baca di seluruh transkrip proyek ini. Waktunya tetap; kalimatnya tidak ditulis ulang.", confirmLabel: "Koreksi" }))) return;
    start(async () => {
      try {
        await flush();
        if (glossary.trim() !== (p.options.glossary ?? "").trim()) await setClipGlossary(p.id, glossary);
        await startStage(p.id, "koreksi");
        window.dispatchEvent(new Event("traktiva:status"));
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal memulai koreksi");
      }
    });
  };
  const captions = useMemo(() => (style.subtitle.on ? clipCaptions(p.cues, clipNow, style.subtitle.words) : []), [p.cues, clipNow, style.subtitle.on, style.subtitle.words]);

  // keys (ignored while typing): Space plays, ← → move 1 s (Shift: 5 s), ↑ ↓ change the clip, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]")) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === "y") {
        e.preventDefault();
        redo();
      } else if (e.key === " ") {
        e.preventDefault();
        setPlaying((v) => !v);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        setPlaying(false);
        seek(Math.min(len, Math.max(0, at + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 5 : 1))));
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        go(e.key === "ArrowUp" ? -1 : 1);
      } else if (e.key === "Escape") setSelected(null);
    };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);

  // a few words only: a whole hook does not fit a thumbnail
  const few = (t: string, n: number) => t.split(/\s+/).slice(0, n).join(" ");
  const hookSample = few(draft.hook || "Hook clip seperti ini", 4);
  const captionSample = few(captions[1]?.text ?? captions[0]?.text ?? "Subtitle seperti ini", 3);

  return (
    <div className={`flex flex-col gap-3 ${screen}`}>
      <header className="flex shrink-0 items-center gap-2">
        <Link href={`/clipping/${p.id}`} onClick={() => void flush()} className={`${btn} h-9`}>
          <ArrowLeft className="size-4" /> Proyek
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base leading-tight font-semibold tracking-tight">{info.title || `Clip ${index + 1}`}</h1>
          <p className="truncate text-xs text-muted-foreground">
            Clip {index + 1} dari {clips.length} · {clock(draft.start)}–{clock(draft.end)} · {Math.round(len)} dtk{c.style ? " · gaya khusus clip ini" : " · gaya proyek"}
          </p>
        </div>
        <button type="button" disabled={index <= 0} onClick={() => go(-1)} title="Clip sebelumnya (↑)" aria-label="Clip sebelumnya" className={iconBtn}>
          <ChevronUp className="size-4" />
        </button>
        <button type="button" disabled={index >= clips.length - 1} onClick={() => go(1)} title="Clip berikutnya (↓)" aria-label="Clip berikutnya" className={iconBtn}>
          <ChevronDown className="size-4" />
        </button>
        <span className="mx-1 h-5 w-px bg-border" />
        <button type="button" disabled={!steps.past || busy} onClick={undo} title="Urungkan (Ctrl+Z)" aria-label="Urungkan" className={iconBtn}>
          <Undo2 className="size-4" />
        </button>
        <button type="button" disabled={!steps.future || busy} onClick={redo} title="Ulangi (Ctrl+Shift+Z)" aria-label="Ulangi" className={iconBtn}>
          <Redo2 className="size-4" />
        </button>
        <span className="flex w-24 items-center gap-1.5 text-[11px] text-muted-foreground" aria-live="polite">
          {saved ? <Check className="size-3 text-status-ok" /> : <Loader2 className="size-3 animate-spin" />}
          {saved ? "Tersimpan" : "Menyimpan…"}
        </span>
        <PresetMenu
          presets={presets}
          style={style}
          disabled={busy}
          onApply={(pr) => {
            edit((d) => ({ ...d, style: { ...d.style, ...pr.style, pic: d.style.pic, resolution: d.style.resolution } }));
            toast.success(`Preset “${pr.name}” dipakai untuk clip ini`);
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Menu clip" className={`${btn} h-9`}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem disabled={busy || pending} onClick={() => void toAll()}>
              <Copy className="size-4" /> Terapkan ke semua clip
            </DropdownMenuItem>
            <DropdownMenuItem disabled={busy || pending || !c.style} onClick={useProjectStyle}>
              <RotateCcw className="size-4" /> Pakai gaya proyek lagi
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={busy}
              onClick={() => edit((d) => ({ ...d, start: c.start, end: c.end }))}
            >
              <Crosshair className="size-4" /> Kembalikan potongan awal
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button type="button" disabled={busy || pending || !!note} onClick={render} className={`${btn} h-9 border-transparent bg-primary text-primary-foreground hover:bg-primary/90`}>
          {busy || note ? <Loader2 className="size-3.5 animate-spin" /> : <Clapperboard className="size-3.5" />}
          {note ?? (busy ? p.progress ?? "Merender…" : "Render")}
        </button>
      </header>

      {busy ? (
        <p className="flex shrink-0 items-center gap-2 rounded-xl border border-status-progress/40 bg-status-progress/8 px-3.5 py-2 text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Proyek sedang diproses ({p.progress ?? "sebentar"}). Perubahan bisa dibuat lagi setelah selesai.
        </p>
      ) : c.status === "failed" ? (
        <p className="flex shrink-0 items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2 text-[13px]">
          <CircleAlert className="size-4 text-destructive" /> {c.error ?? "Render clip ini gagal."} Klik Render untuk mencoba lagi.
        </p>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_20rem] gap-3 xl:grid-cols-[12rem_minmax(0,1fr)_22rem] 2xl:grid-cols-[14rem_minmax(0,1fr)_24rem]">
        {/* the project's clips */}
        <nav aria-label="Clip proyek" className="hidden min-h-0 flex-col overflow-hidden rounded-xl border bg-card xl:flex">
          <p className="shrink-0 border-b px-3 py-2.5 text-xs font-medium">Clip ({clips.length})</p>
          <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto p-1.5">
            {clips.map((x, i) => (
              <li key={x.id}>
                <Link
                  href={`/clipping/${p.id}/clip/${x.id}`}
                  onClick={() => void flush()}
                  aria-current={x.id === c.id ? "page" : undefined}
                  className={`block rounded-lg px-2.5 py-2 text-left transition-colors ${x.id === c.id ? "bg-primary/12 ring-1 ring-primary/40" : "hover:bg-accent"} ${x.selected ? "" : "opacity-55"}`}
                >
                  <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                    <span className="font-mono">{i + 1}.</span> {clock(x.start)}–{clock(x.end)}
                    {x.status === "done" ? <Check className="ml-auto size-3 text-status-ok" aria-label="Sudah dirender" /> : x.status === "failed" ? <CircleAlert className="ml-auto size-3 text-destructive" aria-label="Render gagal" /> : null}
                  </span>
                  <span className="mt-0.5 line-clamp-2 text-xs leading-snug font-medium">{x.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* the monitor */}
        <section className="flex min-h-0 flex-col items-center gap-2 rounded-xl border p-3 text-white" style={CHECKER} onPointerDown={() => setSelected(null)}>
          <div className="flex min-h-0 w-full flex-1 items-center justify-center">
            {canPreview(p.source) ? (
              <div data-stage className="relative h-full overflow-hidden rounded-lg touch-none select-none" onPointerDown={(e) => e.stopPropagation()}>
                <ClipStage ref={stage} src={mediaUrl(p.source)} clip={clipNow} cues={p.cues} style={style} platform={platform} playing={playing} mediaSrc={mediaUrl} onScreen={setOnScreen} onTime={setAt} />
                {!busy && onScreen.pic ? (
                  <PictureHandle
                    box={onScreen.pic}
                    frame={onScreen}
                    origin={pic}
                    active={selected === "picture"}
                    onSelect={() => pick("picture")}
                    onChange={(v) => setStyle({ pic: v })}
                    onDone={stepDone}
                  />
                ) : null}
                {!busy && onScreen.title ? (
                  <TextHandle
                    box={onScreen.title}
                    frame={onScreen}
                    origin={{ x: style.title.style.x, y: style.title.style.y, size: style.title.style.size }}
                    active={selected === "title"}
                    onSelect={() => pick("title")}
                    onChange={(x, y, size) => title({ style: { ...style.title.style, x, y, size } })}
                    onDone={stepDone}
                    label="Kartu judul"
                  />
                ) : null}
                {!busy && onScreen.caption ? (
                  <TextHandle
                    box={onScreen.caption}
                    frame={onScreen}
                    origin={{ x: style.subtitle.style.x, y: style.subtitle.style.y, size: style.subtitle.style.size }}
                    active={selected === "caption"}
                    onSelect={() => pick("caption")}
                    onChange={(x, y, size) => subtitle({ style: { ...style.subtitle.style, x, y, size } })}
                    onDone={stepDone}
                    label="Subtitle"
                  />
                ) : null}
                {!busy && onScreen.mark ? (
                  <TextHandle
                    box={onScreen.mark}
                    frame={onScreen}
                    origin={{ x: mark.style.x, y: mark.style.y, size: mark.style.size }}
                    active={selected === "mark"}
                    onSelect={() => pick("mark")}
                    onChange={(x, y, size) => setMark({ style: { ...mark.style, x, y, size } })}
                    onDone={stepDone}
                    label="Watermark"
                  />
                ) : null}
              </div>
            ) : (
              <div className="grid aspect-[9/16] h-full place-items-center rounded-lg border border-dashed p-4 text-center text-xs text-white/70">Video sumber ini belum bisa diputar di sini.</div>
            )}
          </div>
          <div className="flex w-full max-w-md items-center gap-2 text-xs text-white/80">
            <button type="button" onClick={() => setPlaying((v) => !v)} aria-label={playing ? "Jeda" : "Putar"} title="Putar / jeda (Spasi)" className="grid size-8 shrink-0 place-items-center rounded-full bg-white text-black hover:bg-white/85">
              {playing ? <Pause className="size-4" /> : <Play className="size-4 fill-current" />}
            </button>
            <span className="font-mono tabular-nums">
              {clock(at)} / {clock(len)}
            </span>
            <span className="ml-auto truncate text-[11px] text-white/55">Klik video, judul, atau subtitle untuk mengubahnya · gulir untuk zoom</span>
          </div>
        </section>

        {/* properties */}
        <aside className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
          <div role="tablist" aria-label="Properti" className="grid shrink-0 grid-cols-6 gap-0.5 border-b p-1">
            {TABS.map(({ v, label, icon: Icon }) => (
              <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)} className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-md text-[11px] font-medium transition-colors ${tab === v ? "bg-primary/10 text-brand-light" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <Icon className="size-4" />
                {label}
              </button>
            ))}
          </div>
          <fieldset disabled={busy} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3.5 disabled:opacity-60">
            {tab === "video" && (
              <>
                <Group title="Cara mengisi layar" note={CLIP_LAYOUTS.find((l) => l.id === style.layout)?.note}>
                  <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Cara mengisi layar">
                    {CLIP_LAYOUTS.map((l) => (
                      <Tile key={l.id} label={l.label} on={style.layout === l.id} onPick={() => setStyle({ layout: l.id, pic: undefined })}>
                        <Thumb src={`/clip-styles/layout-${l.id}.jpg`} alt="" className="mx-auto h-24 w-full rounded-lg object-contain" />
                      </Tile>
                    ))}
                  </div>
                </Group>
                <Group title="Posisi & ukuran" note="Atau seret video di layar, gulir mouse untuk zoom">
                  <Slider label="Zoom" min={PIC_ZOOM[0] * 100} max={PIC_ZOOM[1] * 100} step={1} value={Math.round(pic.zoom * 100)} shown={`${Math.round(pic.zoom * 100)}%`} onChange={(v) => setStyle({ pic: { ...pic, zoom: v / 100 } })} />
                  <Slider label="Geser kiri-kanan" min={-50} max={150} step={1} value={Math.round(pic.x * 100)} shown={`${Math.round(pic.x * 100)}%`} onChange={(v) => setStyle({ pic: { ...pic, x: v / 100 } })} />
                  <Slider label="Geser atas-bawah" min={-50} max={150} step={1} value={Math.round(pic.y * 100)} shown={`${Math.round(pic.y * 100)}%`} onChange={(v) => setStyle({ pic: { ...pic, y: v / 100 } })} />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={`${chip} ${chipOff}`} onClick={() => setStyle({ pic: { ...pic, x: 0.5, y: 0.5 } })}>
                      <Crosshair className="mr-1.5 size-3.5" /> Tengahkan
                    </button>
                    <button type="button" className={`${chip} ${chipOff}`} onClick={() => setStyle({ pic: undefined })} disabled={!style.pic}>
                      <Maximize className="mr-1.5 size-3.5" /> Kembalikan
                    </button>
                  </div>
                </Group>
                <Group title="Suara asli" note="Volume suara dari video">
                  <Slider label="Volume" min={0} max={200} step={5} value={Math.round((style.volume ?? 1) * 100)} shown={`${Math.round((style.volume ?? 1) * 100)}%`} onChange={(v) => setStyle({ volume: v / 100 })} />
                  {(style.volume ?? 1) > 1 ? <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Volume2 className="size-3.5" /> Lebih dari 100% hanya terdengar di hasil render.</p> : null}
                </Group>
              </>
            )}

            {tab === "arrange" && (
              <Arrange
                projectId={p.id}
                clipId={c.id}
                selected={clips.filter((x) => x.selected).map((x) => x.id)}
                busy={busy}
                beforeAi={flush}
                duration={p.duration ?? 0}
                parts={parts}
                broll={draft.edit.broll ?? []}
                length={len}
                at={at}
                picked={pickedBroll}
                onPick={setPickedBroll}
                onParts={setParts}
                onBroll={setBroll}
                onSeek={seek}
              />
            )}

            {tab === "title" && (
              <>
                <Group title="Kartu judul" note="Hook di awal clip" action={<Switch on={style.title.on} onToggle={() => title({ on: !style.title.on })} label="Tampilkan kartu judul" />}>
                  <label className={fieldLabel}>
                    <span>Teks hook</span>
                    <input value={draft.hook} maxLength={120} onChange={(e) => edit((d) => ({ ...d, hook: e.target.value }))} placeholder="Kalimat pembuka yang bikin penasaran" className={field} />
                  </label>
                  {style.title.on && <Slider label="Lama tampil" min={0.5} max={Math.max(1, Math.min(15, len))} step={0.5} value={style.title.sec} shown={`${style.title.sec} dtk`} onChange={(v) => title({ sec: v })} />}
                </Group>
                {style.title.on && (
                  <>
                    <Looks list={TITLE_LOOKS} current={style.title.look} sample={hookSample} onPick={(id) => title(applyLook(style.title, TITLE_LOOKS, id))} />
                    <TextPanel value={style.title.style} onChange={(patch) => title({ look: "", style: { ...style.title.style, ...patch } })} />
                    <button type="button" className={`${chip} ${chipOff}`} onClick={() => { const t = lookStyle(TITLE_LOOKS, style.title.look); title({ style: { ...style.title.style, x: t.x, y: t.y } }); }}>
                      <RotateCcw className="mr-1.5 size-3.5" /> Kembalikan posisi
                    </button>
                  </>
                )}
              </>
            )}

            {tab === "subtitle" && (
              <>
                <Group title="Subtitle" note="Ucapan di video, dari transkrip" action={<Switch on={style.subtitle.on} onToggle={() => subtitle({ on: !style.subtitle.on })} label="Tampilkan subtitle" />}>
                  {style.subtitle.on && (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">Kata per baris</span>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button key={n} type="button" aria-pressed={style.subtitle.words === n} onClick={() => subtitle({ words: n })} className={`${chip} h-7 px-2.5 ${style.subtitle.words === n ? chipOn : chipOff}`}>
                            {n}
                          </button>
                        ))}
                      </div>
                      <button type="button" aria-pressed={style.subtitle.style.karaoke} onClick={() => subtitle({ style: { ...style.subtitle.style, karaoke: !style.subtitle.style.karaoke } })} className={`${chip} ${style.subtitle.style.karaoke ? chipOn : chipOff}`}>
                        Sorot kata yang diucapkan
                      </button>
                    </>
                  )}
                </Group>
                {style.subtitle.on && (
                  <>
                    <Looks list={SUBTITLE_LOOKS} current={style.subtitle.look} sample={captionSample} onPick={(id) => subtitle(applyLook(style.subtitle, SUBTITLE_LOOKS, id))} />
                    <TextPanel value={style.subtitle.style} karaoke onChange={(patch) => subtitle({ look: "", style: { ...style.subtitle.style, ...patch } })} />
                    <button type="button" className={`${chip} ${chipOff}`} onClick={() => { const t = lookStyle(SUBTITLE_LOOKS, style.subtitle.look); subtitle({ style: { ...style.subtitle.style, x: t.x, y: t.y } }); }}>
                      <RotateCcw className="mr-1.5 size-3.5" /> Kembalikan posisi
                    </button>
                  </>
                )}
                <Group title="Koreksi dengan AI" note="Membetulkan nama, istilah, dan ejaan di seluruh transkrip">
                  <label className={fieldLabel}>
                    <span>Nama & istilah penting (opsional)</span>
                    <textarea
                      value={glossary}
                      onChange={(e) => setGlossary(e.target.value)}
                      onBlur={saveGlossary}
                      maxLength={600}
                      rows={2}
                      placeholder="mis. Thom Haye, Persib, Bojan Hodak, Lion City Sailors"
                      className={`${field} h-auto min-h-14 resize-y py-2 text-xs`}
                    />
                  </label>
                  <button type="button" disabled={busy || pending} onClick={() => void correct()} className={`${chip} ${chipOff}`}>
                    <SpellCheck className="mr-1.5 size-3.5" /> Koreksi semua subtitle dengan AI
                  </button>
                </Group>
                <Group title="Perbaiki teks" note="Salah dengar? Ubah kata-katanya di sini">
                  <ul className="space-y-1.5">
                    {lines.map(({ cue, i }) => (
                      <li key={`${i}-${cue.text}`} className="flex items-start gap-2">
                        <button type="button" onClick={() => seek(Math.max(0, cue.start - draft.start))} title="Putar dari sini" className="mt-1.5 shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums hover:text-foreground">
                          {clock(Math.max(0, cue.start - draft.start))}
                        </button>
                        <textarea
                          rows={1}
                          defaultValue={cue.text}
                          maxLength={500}
                          aria-label={`Teks subtitle ${clock(Math.max(0, cue.start - draft.start))}`}
                          onBlur={(e) => {
                            const text = e.target.value.trim();
                            if (text && text !== cue.text) fixLine(i, text);
                          }}
                          className={`${field} h-auto min-h-8 resize-y py-1.5 text-xs`}
                        />
                      </li>
                    ))}
                    {!lines.length ? <li className="text-[11px] text-muted-foreground">Tidak ada ucapan di potongan ini.</li> : null}
                  </ul>
                </Group>
              </>
            )}

            {tab === "brand" && (
              <>
                <Group title="Watermark" note="Nama channel, tampil sepanjang clip" action={<Switch on={mark.on} onToggle={() => setMark({ on: !mark.on, text: mark.text || "@" })} label="Tampilkan watermark" />}>
                  <input value={mark.text} maxLength={40} onChange={(e) => setMark({ text: e.target.value })} placeholder="@namachannel" className={field} aria-label="Teks watermark" />
                </Group>
                {mark.on && <TextPanel value={mark.style} onChange={(patch) => setMark({ style: { ...mark.style, ...patch } })} />}
                <Group title="Bilah progres" note="Garis yang memanjang selama clip diputar" action={<Switch on={bar.on} onToggle={() => setBar({ on: !bar.on })} label="Tampilkan bilah progres" />}>
                  {bar.on && (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {["#ff2d55", "#ffe03d", "#39ff88", "#38bdf8", "#ffffff", "#ff7a1a"].map((c) => (
                          <button key={c} type="button" onClick={() => setBar({ color: c })} aria-label={`Warna ${c}`} aria-pressed={bar.color === c} className={`size-7 rounded-md border-2 ${bar.color === c ? "border-primary" : "border-transparent ring-1 ring-border"}`} style={{ background: c }} />
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        {([[true, "Atas"], [false, "Bawah"]] as const).map(([top, label]) => (
                          <button key={label} type="button" aria-pressed={bar.top === top} onClick={() => setBar({ top })} className={`${chip} h-7 px-2.5 ${bar.top === top ? chipOn : chipOff}`}>
                            {label}
                          </button>
                        ))}
                      </div>
                      <Slider label="Tebal" min={2} max={30} step={1} value={Math.round(bar.size * 1000)} shown={`${Math.round(bar.size * 1920)} px`} onChange={(v) => setBar({ size: v / 1000 })} />
                    </>
                  )}
                </Group>
              </>
            )}

            {tab === "info" && (
              <Group title="Teks unggahan" note="Dipakai saat clip dijadwalkan atau diunggah">
                <label className={fieldLabel}>
                  <span>Judul</span>
                  <input value={info.title} maxLength={200} onChange={(e) => setInfo((v) => ({ ...v, title: e.target.value }))} onBlur={saveInfo} className={field} />
                </label>
                <label className={fieldLabel}>
                  <span>Judul cover</span>
                  <input value={info.coverTitle} maxLength={120} onChange={(e) => setInfo((v) => ({ ...v, coverTitle: e.target.value }))} onBlur={saveInfo} className={field} />
                </label>
                <label className={fieldLabel}>
                  <span>Caption</span>
                  <textarea value={info.caption} maxLength={2000} rows={6} onChange={(e) => setInfo((v) => ({ ...v, caption: e.target.value }))} onBlur={saveInfo} className={`${field} h-auto min-h-28 resize-y py-2`} />
                </label>
                <label className={fieldLabel}>
                  <span>Tag (pisahkan dengan koma)</span>
                  <input value={info.tags} onChange={(e) => setInfo((v) => ({ ...v, tags: e.target.value }))} onBlur={saveInfo} className={field} />
                </label>
              </Group>
            )}
          </fieldset>
        </aside>
      </div>

      <section className="shrink-0 rounded-xl border bg-card px-3 pt-2.5 pb-3">
        <ClipTimeline
          duration={p.duration ?? 0}
          parts={parts}
          broll={draft.edit.broll ?? []}
          cues={p.cues}
          titleSec={style.title.on ? style.title.sec : null}
          captions={captions}
          at={at}
          selected={pickedBroll}
          onSeek={(t) => {
            setPlaying(false);
            seek(t);
          }}
          onParts={(list) => (busy ? undefined : setParts(list))}
          onBroll={(list) => (busy ? undefined : setBroll(list))}
          onSelect={(w) => {
            setTab("arrange");
            setPickedBroll("broll" in w ? w.broll : null);
          }}
          onTitleSec={(sec) => (busy ? undefined : title({ sec }))}
          onDone={stepDone}
        />
      </section>
    </div>
  );
}

/** The ready-made looks of a text: the first few, the rest one click away. */
function Looks({ list, current, sample, onPick }: { list: { id: string; label: string; use: string; style: CaptionStyle }[]; current: string; sample: string; onPick: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 6);
  return (
    <Group
      title="Template"
      note={`${list.length} gaya siap pakai`}
      action={
        <button type="button" onClick={() => setAll((v) => !v)} className="text-[11px] font-medium text-brand-light hover:underline">
          {all ? "Ringkas" : "Lihat semua"}
        </button>
      }
    >
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Template teks">
        {shown.map((l) => (
          <Tile key={l.id} label={l.label} title={l.use} on={current === l.id} onPick={() => onPick(l.id)}>
            <Swatch style={l.style} text={sample} />
          </Tile>
        ))}
      </div>
    </Group>
  );
}
