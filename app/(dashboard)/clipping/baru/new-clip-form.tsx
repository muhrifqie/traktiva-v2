"use client";

import { useState, useSyncExternalStore, useTransition, type ClipboardEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Film, FolderOpen, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CLIP_COUNTS, CLIP_LENGTHS, CLIP_PLATFORMS, CLIP_PLATFORM_LABEL, DEFAULT_CLIP_OPTIONS, videoIdOf, type ClipOptions, type ClipPreset } from "@/lib/clipping/shared";
import { createClip } from "../actions";
import { LinkPreview, type LinkMeta } from "./link-preview";

const input = "h-10 w-full rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";

const subscribe = () => () => {};
/** The desktop app exposes a file picker; plain browsers get the path field only. */
const useDesktop = () => useSyncExternalStore(subscribe, () => !!window.desktop?.pickVideoFile, () => false);

/** One setting: its name and a row of equal buttons, one of them on. */
function Choice<T>({ label, value, options, onPick }: { label: string; value: T; options: { value: T; label: string }[]; onPick: (v: T) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="grid gap-1 rounded-lg bg-muted p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onPick(o.value)}
            className={`h-8 truncate rounded-md px-2 text-xs font-medium transition-colors ${value === o.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const SHORT: Record<string, string> = { instagram_reels: "Reels", youtube_shorts: "Shorts" };

export function NewClipForm({ presets }: { presets: ClipPreset[] }) {
  const router = useRouter();
  const desktop = useDesktop();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"url" | "file">("url");
  const [url, setUrl] = useState("");
  const [meta, setMeta] = useState<LinkMeta | null>(null); // what the pasted link points to
  const [path, setPath] = useState("");
  const [title, setTitle] = useState(""); // empty until the user types: the video's own title is the default name
  const [platform, setPlatform] = useState<ClipOptions["platforms"][number]>(DEFAULT_CLIP_OPTIONS.platforms[0]);
  const [length, setLength] = useState<(typeof CLIP_LENGTHS)[number]>(CLIP_LENGTHS[1]);
  const [maxClips, setMaxClips] = useState<number>(DEFAULT_CLIP_OPTIONS.maxClips);
  const [language, setLanguage] = useState<ClipOptions["language"]>("auto");
  const [preset, setPreset] = useState(""); // a saved look for every clip of the project ("" = the default one)
  const [glossary, setGlossary] = useState("");
  const [about, setAbout] = useState(""); // the link's description: context for the AI subtitle correction

  const fileTitle = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "";
  const link = kind === "url" ? (videoIdOf(url) ? meta : null) : null; // only while the field holds a link
  const name = title.trim() || (kind === "url" ? link?.title || "Video YouTube" : fileTitle || "Nama proyek");
  const pick = async () => {
    const file = await window.desktop?.pickVideoFile?.();
    if (file) setPath(file);
  };
  // a YouTube link pasted into the file field belongs in the link field
  const catchLink = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (videoIdOf(text)) {
      e.preventDefault();
      setKind("url");
      setUrl(text.trim());
    }
  };
  const submit = () => {
    if (kind === "file" && !path.trim()) return void toast.error("Pilih file video dulu.");
    if (kind === "url" && !videoIdOf(url)) return void toast.error("Tempel link video YouTube dulu.");
    if (!name) return void toast.error("Isi nama proyeknya.");
    start(async () => {
      try {
        const { id } = await createClip({
          title: name,
          source: kind === "file" ? { kind, path } : { kind, url: url.trim() },
          options: {
            platforms: [platform],
            maxClips,
            minSec: length.minSec,
            maxSec: length.maxSec,
            language,
            style: presets.find((x) => x.id === preset)?.style,
            glossary: glossary.trim() || undefined,
            about: kind === "url" && about ? about.slice(0, 400) : undefined,
          },
        });
        router.push(`/clipping/${id}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal membuat proyek");
      }
    });
  };

  const step = (n: number, title: string) => (
    <h2 className="flex items-center gap-2 text-sm font-semibold">
      <span className="grid size-5 place-items-center rounded-full bg-primary/15 text-[11px] text-brand-light">{n}</span>
      {title}
    </h2>
  );

  return (
    <form
      className="w-full space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-3">
          {step(1, "Video sumber")}
          <div role="group" aria-label="Sumber video" className="ml-auto grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
            {(
              [
                ["url", Link2, "Link YouTube"],
                ["file", Film, "File di PC ini"],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={kind === id}
                onClick={() => setKind(id)}
                className={`flex h-7 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${kind === id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        {kind === "url" ? (
          <label className="relative block">
            <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={url} onChange={(e) => setUrl(e.target.value)} onPaste={catchLink} placeholder="Tempel link YouTube: https://www.youtube.com/watch?v=…" spellCheck={false} inputMode="url" autoFocus className={`${input} pl-9`} />
          </label>
        ) : (
          <label className="relative block">
            <Film className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={path} onChange={(e) => setPath(e.target.value)} onPaste={catchLink} placeholder="D:\Video\podcast.mp4" spellCheck={false} className={`${input} pl-9 ${desktop ? "pr-28" : ""}`} />
            {desktop ? (
              <button type="button" onClick={() => void pick()} className="absolute top-1/2 right-1.5 flex h-7 -translate-y-1/2 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-accent">
                <FolderOpen className="size-3.5" /> Pilih video…
              </button>
            ) : null}
          </label>
        )}
        {kind === "url" ? (
          <LinkPreview url={url} minSec={length.minSec} maxClips={maxClips} onMeta={setMeta} onLanguage={(code) => code === "id" && setLanguage("id")} onAbout={setAbout} />
        ) : (
          <p className="text-xs text-muted-foreground">MP4, WebM, MOV, MKV, atau AVI. File tidak disalin kalau ada di drive yang sama dengan folder video Traktiva.</p>
        )}
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-4">
        {step(2, "Pengaturan clip")}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Choice label="Diposting ke" value={platform} onPick={setPlatform} options={CLIP_PLATFORMS.map((id) => ({ value: id, label: SHORT[id] ?? CLIP_PLATFORM_LABEL[id] }))} />
          <Choice label="Panjang tiap clip (detik)" value={length} onPick={setLength} options={CLIP_LENGTHS.map((l) => ({ value: l, label: l.label.replace(" detik", "") }))} />
          <Choice label="Jumlah clip maksimal" value={maxClips} onPick={setMaxClips} options={CLIP_COUNTS.map((n) => ({ value: n as number, label: String(n) }))} />
          <Choice label="Bahasa judul & caption" value={language} onPick={setLanguage} options={[{ value: "auto" as const, label: "Ikuti video" }, { value: "id" as const, label: "Indonesia" }]} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,3fr)]">
          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-muted-foreground">Preset gaya</span>
            <select value={preset} onChange={(e) => setPreset(e.target.value)} className={input}>
              <option value="">Bawaan</option>
              {presets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1.5">
            <span className="block text-xs font-medium text-muted-foreground">Nama & istilah penting (opsional, agar subtitle dieja benar oleh AI)</span>
            <input value={glossary} onChange={(e) => setGlossary(e.target.value)} maxLength={600} placeholder="mis. Thom Haye, Persib, Bojan Hodak, Lion City Sailors" className={input} />
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-end">
        <label className="min-w-0 flex-1 space-y-1.5">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <span className="grid size-5 place-items-center rounded-full bg-primary/15 text-[11px] text-brand-light">3</span>
            Nama proyek <span className="text-xs font-normal text-muted-foreground">(opsional)</span>
          </span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "url" ? link?.title || "Judul video" : fileTitle || "Nama proyek"} maxLength={120} className={input} />
        </label>
        <button type="submit" disabled={pending} className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60">
          {pending ? <Loader2 className="size-4 animate-spin" /> : null} Buat proyek clipping <ArrowRight className="size-4" />
        </button>
      </section>
    </form>
  );
}
