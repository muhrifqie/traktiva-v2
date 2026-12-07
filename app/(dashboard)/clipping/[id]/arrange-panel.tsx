"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Film, FolderOpen, Image as ImageIcon, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { clock, JOIN_LABEL, parseClock, type ClipBroll, type ClipJoin, type ClipPart } from "@/lib/clipping/shared";
import { addBrollFile } from "../actions";
import { chip, chipOff, chipOn, Group, Slider } from "./editor-ui";
import { AutoBroll } from "./auto-broll";

// "Susun": what the clip is made of. A-roll = the talking footage the clip is built on: its own span, and more
// moments of the same video after it, each joined by a plain cut, a J-cut (the next voice is heard before its
// picture) or an L-cut (the voice runs on over the next picture). B-roll = other footage over the A-roll for a
// while (another moment of the video, or a video or picture from this PC) while the A-roll's voice plays on.

const field = "h-8 w-full rounded-lg border bg-background px-2 font-mono text-xs tabular-nums outline-none focus:border-ring";
const subscribe = () => () => {};
const useDesktop = () => useSyncExternalStore(subscribe, () => !!window.desktop?.pickMediaFile, () => false);
const uid = () => Math.random().toString(36).slice(2, 10);

/** A time typed as 1:35 or 95; taken when the field is left (or Enter). */
function Clock({ value, onCommit, label }: { value: number; onCommit: (sec: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text == null) return;
    const v = parseClock(text);
    setText(null);
    if (v == null) return void toast.error("Tulis waktu seperti 1:35 atau 95.");
    onCommit(v);
  };
  return (
    <label className="min-w-0 flex-1 space-y-1">
      <span className="block text-[11px] text-muted-foreground">{label}</span>
      <input value={text ?? clock(value)} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} className={field} />
    </label>
  );
}

const JOIN_NOTE: Record<ClipJoin["kind"], string> = {
  cut: "Gambar dan suara berganti bersamaan.",
  j: "Suara bagian ini sudah terdengar sebelum gambarnya muncul: penonton ditarik ke adegan berikutnya.",
  l: "Suara bagian sebelumnya masih terdengar saat gambar ini muncul: obrolan mengalir, tidak terputus.",
};

export function Arrange({
  projectId,
  clipId,
  selected,
  busy,
  beforeAi,
  duration,
  parts,
  broll,
  length,
  at,
  picked,
  onPick,
  onParts,
  onBroll,
  onSeek,
}: {
  projectId: number;
  clipId: number;
  selected: number[]; // the project's clips picked for render (the AI's "every clip")
  busy: boolean;
  beforeAi: () => Promise<void>; // save what is still unsaved before the AI writes this clip
  duration: number;
  parts: ClipPart[];
  broll: ClipBroll[];
  length: number;
  at: number;
  picked: string | null;
  onPick: (id: string | null) => void;
  onParts: (list: ClipPart[]) => void;
  onBroll: (list: ClipBroll[]) => void;
  onSeek: (sec: number) => void;
}) {
  const desktop = useDesktop();
  const [pending, start] = useTransition();
  const [path, setPath] = useState("");
  const max = duration || Infinity;

  const setPart = (i: number, patch: Partial<ClipPart>) => {
    const next = parts.map((p, k) => (k === i ? { ...p, ...patch } : p));
    const p = next[i];
    if (!(p.end - p.start >= 1)) return void toast.error("Bagian minimal 1 detik: akhir harus setelah awal.");
    if (p.end > max + 0.5) return void toast.error("Akhir bagian melebihi durasi video.");
    onParts(next);
  };
  const addPart = () => {
    const last = parts[parts.length - 1];
    const s = Math.min(Math.max(0, max - 6), last.end + 5);
    onParts([...parts, { start: s, end: Math.min(max, s + 6), join: { kind: "cut", sec: 0.6 } }]);
    toast.success("Bagian ditambahkan. Atur awal dan akhirnya, atau seret di timeline.");
  };

  const setB = (id: string, patch: Partial<ClipBroll>) => onBroll(broll.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const place = Math.min(Math.max(0, at), Math.max(0, length - 1));
  const addFromVideo = () => {
    const r: ClipBroll = { id: uid(), at: place, dur: Math.min(3, Math.max(0.5, length - place)), file: null, image: false, from: Math.min(Math.max(0, max - 5), parts[parts.length - 1].end + 10), zoom: 1 };
    onBroll([...broll, r]);
    onPick(r.id);
  };
  const addFile = (file: string) =>
    start(async () => {
      try {
        const f = await addBrollFile(projectId, file);
        const r: ClipBroll = { id: uid(), at: place, dur: Math.min(f.image ? 2.5 : Math.min(4, f.seconds || 4), Math.max(0.5, length - place)), file: f.file, image: f.image, from: 0, zoom: 1 };
        onBroll([...broll, r]);
        onPick(r.id);
        setPath("");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "File gagal ditambahkan");
      }
    });
  const pickFile = async () => {
    const f = await window.desktop?.pickMediaFile?.();
    if (f) addFile(f);
  };

  return (
    <>
      <Group title="A-roll" note="Video utama. Gabungkan beberapa momen dari video yang sama">
        <ol className="space-y-2.5">
          {parts.map((p, i) => (
            <li key={i} className="space-y-2 rounded-lg border bg-background/50 p-2.5">
              {i > 0 ? (
                <div className="space-y-1.5 border-b pb-2.5">
                  <span className="text-[11px] font-medium">Sambungan dari bagian {i}</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(["cut", "j", "l"] as const).map((k) => (
                      <button key={k} type="button" aria-pressed={p.join.kind === k} onClick={() => setPart(i, { join: { kind: k, sec: p.join.sec || 0.6 } })} className={`${chip} h-7 justify-center px-1 ${p.join.kind === k ? chipOn : chipOff}`}>
                        {JOIN_LABEL[k]}
                      </button>
                    ))}
                  </div>
                  {p.join.kind !== "cut" ? <Slider label="Geser suara" min={0.2} max={2} step={0.1} value={p.join.sec} shown={`${p.join.sec.toFixed(1)} dtk`} onChange={(v) => setPart(i, { join: { ...p.join, sec: v } })} /> : null}
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{JOIN_NOTE[p.join.kind]}</p>
                </div>
              ) : null}
              <div className="flex items-end gap-2">
                <span className="mb-1.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 text-[10px] font-semibold text-brand-light">{i + 1}</span>
                <Clock label="Awal" value={p.start} onCommit={(v) => setPart(i, { start: v })} />
                <Clock label="Akhir" value={p.end} onCommit={(v) => setPart(i, { end: v })} />
                {i > 0 ? (
                  <button type="button" onClick={() => onParts(parts.filter((_, k) => k !== i))} title="Hapus bagian ini" aria-label={`Hapus bagian ${i + 1}`} className="mb-0.5 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                    <Trash2 className="size-3.5" />
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
        <button type="button" onClick={addPart} disabled={parts.length >= 10} className={`${chip} ${chipOff}`}>
          <Plus className="mr-1.5 size-3.5" /> Tambah bagian
        </button>
      </Group>

      <Group title="B-roll" note="Tutup A-roll dengan cuplikan lain; suara A-roll tetap jalan">
        <AutoBroll projectId={projectId} clipId={clipId} selected={selected} busy={busy} beforeStart={beforeAi} />
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={addFromVideo} className={`${chip} ${chipOff}`}>
            <Film className="mr-1.5 size-3.5" /> Dari video ini
          </button>
          {desktop ? (
            <button type="button" disabled={pending} onClick={() => void pickFile()} className={`${chip} ${chipOff}`}>
              {pending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <FolderOpen className="mr-1.5 size-3.5" />} Dari file…
            </button>
          ) : null}
        </div>
        {!desktop ? (
          <form
            className="flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (path.trim()) addFile(path.trim());
            }}
          >
            <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="D:\Video\gameplay.mp4 atau gambar.png" className={`${field} font-sans`} aria-label="Lokasi file B-roll" />
            <button type="submit" disabled={pending || !path.trim()} className={`${chip} ${chipOff} shrink-0`}>
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : "Tambah"}
            </button>
          </form>
        ) : null}
        <p className="text-[11px] text-muted-foreground">B-roll baru diletakkan di posisi pemutar ({clock(place)}).</p>
        <ul className="space-y-2">
          {broll.map((r, i) => (
            <li key={r.id} className={`space-y-2 rounded-lg border p-2.5 ${picked === r.id ? "border-emerald-400 bg-emerald-500/8" : "bg-background/50"}`} onClick={() => onPick(r.id)}>
              <div className="flex items-center gap-2">
                {r.image ? <ImageIcon className="size-3.5 text-emerald-400" /> : <Film className="size-3.5 text-emerald-400" />}
                <button type="button" onClick={() => onSeek(r.at)} className="min-w-0 flex-1 text-left hover:underline" title="Putar dari sini">
                  <span className="block truncate text-xs font-medium">
                    {r.auto ? <span className="mr-1 rounded bg-primary/15 px-1 text-[10px] text-brand-light">AI</span> : null}
                    B-roll {i + 1} · {r.file ? r.file.split("/").pop() : `video ini ${clock(r.from)}`}
                  </span>
                  {r.credit ? <span className="block truncate text-[10px] text-muted-foreground">{r.credit}</span> : null}
                </button>
                <button type="button" onClick={() => onBroll(broll.filter((x) => x.id !== r.id))} title="Hapus B-roll" aria-label={`Hapus B-roll ${i + 1}`} className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <div className="flex gap-2">
                <Clock label="Tampil di clip" value={r.at} onCommit={(v) => setB(r.id, { at: Math.max(0, Math.min(v, length - 0.5)) })} />
                {!r.image ? <Clock label={r.file ? "Mulai dari" : "Momen di video"} value={r.from} onCommit={(v) => setB(r.id, { from: Math.max(0, r.file ? v : Math.min(v, max - 0.5)) })} /> : null}
              </div>
              <Slider label="Lama" min={0.5} max={Math.max(1, Math.min(20, length))} step={0.1} value={r.dur} shown={`${r.dur.toFixed(1)} dtk`} onChange={(v) => setB(r.id, { dur: Math.min(v, length - r.at) })} />
              <Slider label="Zoom" min={100} max={300} step={5} value={Math.round(r.zoom * 100)} shown={`${Math.round(r.zoom * 100)}%`} onChange={(v) => setB(r.id, { zoom: v / 100 })} />
            </li>
          ))}
        </ul>
      </Group>
    </>
  );
}
