"use client";

import { useState, useSyncExternalStore, useTransition, type ClipboardEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Film, FolderOpen, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CLIP_COUNTS, CLIP_LENGTHS, CLIP_PLATFORMS, CLIP_PLATFORM_LABEL, DEFAULT_CLIP_OPTIONS, videoIdOf, type ClipOptions } from "@/lib/clipping/shared";
import { createClip } from "../actions";
import { LinkPreview, type LinkMeta } from "./link-preview";

const input = "h-10 w-full rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";
const chip = "flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors";
const chipOn = "border-primary/50 bg-primary/10 text-brand-light";
const chipOff = "bg-background text-muted-foreground hover:text-foreground";

const subscribe = () => () => {};
/** The desktop app exposes a file picker; plain browsers get the path field only. */
const useDesktop = () => useSyncExternalStore(subscribe, () => !!window.desktop?.pickVideoFile, () => false);

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export function NewClipForm() {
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
          options: { platforms: [platform], maxClips, minSec: length.minSec, maxSec: length.maxSec, language },
        });
        router.push(`/clipping/${id}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal membuat proyek");
      }
    });
  };

  return (
    <div className="grid flex-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className="flex h-full flex-col gap-3 rounded-xl border bg-card p-4">
        <div role="group" aria-label="Sumber video" className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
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
              className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-colors ${kind === id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>

        {kind === "url" ? (
          <label className="relative block">
            <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input value={url} onChange={(e) => setUrl(e.target.value)} onPaste={catchLink} placeholder="https://www.youtube.com/watch?v=…" spellCheck={false} inputMode="url" className={`${input} pl-9`} />
          </label>
        ) : (
          <div className="space-y-3">
            <label className="relative block">
              <Film className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <input value={path} onChange={(e) => setPath(e.target.value)} onPaste={catchLink} placeholder="D:\Video\podcast.mp4" spellCheck={false} className={`${input} pl-9 ${desktop ? "pr-28" : ""}`} />
              {desktop ? (
                <button type="button" onClick={() => void pick()} className="absolute top-1/2 right-1.5 flex h-7 -translate-y-1/2 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-accent">
                  <FolderOpen className="size-3.5" /> Pilih video…
                </button>
              ) : null}
            </label>
            <div className="grid flex-1 place-items-center rounded-xl border border-dashed p-10 text-center">
              <span className="space-y-1.5">
                <Film className="mx-auto block size-7 text-muted-foreground" />
                <span className="block text-sm font-medium">Pilih video dari PC ini</span>
                <span className="block text-xs text-muted-foreground">MP4, WebM, MOV, MKV, atau AVI. File tidak disalin kalau ada di drive yang sama dengan folder video Traktiva.</span>
              </span>
            </div>
          </div>
        )}
        {kind === "url" ? <LinkPreview url={url} minSec={length.minSec} maxClips={maxClips} onMeta={setMeta} onLanguage={(code) => code === "id" && setLanguage("id")} /> : null}
      </section>

      <section className="flex h-full flex-col gap-5 rounded-xl border bg-card p-4">
        <h2 className="text-sm font-semibold">Pengaturan clip</h2>
        <div className="space-y-5">
          <Field label="Diposting ke">
            <div className="flex flex-wrap gap-1.5">
              {CLIP_PLATFORMS.map((id) => (
                <button key={id} type="button" aria-pressed={platform === id} onClick={() => setPlatform(id)} className={`${chip} ${platform === id ? chipOn : chipOff}`}>
                  {CLIP_PLATFORM_LABEL[id]}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Panjang clip">
            <div className="flex flex-wrap gap-1.5">
              {CLIP_LENGTHS.map((l) => (
                <button key={l.label} type="button" aria-pressed={length === l} onClick={() => setLength(l)} className={`${chip} ${length === l ? chipOn : chipOff}`}>
                  {l.label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Jumlah maksimal">
            <div className="flex flex-wrap gap-1.5">
              {CLIP_COUNTS.map((n) => (
                <button key={n} type="button" aria-pressed={maxClips === n} onClick={() => setMaxClips(n)} className={`${chip} ${maxClips === n ? chipOn : chipOff}`}>
                  {n} clip
                </button>
              ))}
            </div>
          </Field>
          <Field label="Bahasa caption">
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={language === "auto"} onClick={() => setLanguage("auto")} className={`${chip} ${language === "auto" ? chipOn : chipOff}`}>Ikuti video</button>
              <button type="button" aria-pressed={language === "id"} onClick={() => setLanguage("id")} className={`${chip} ${language === "id" ? chipOn : chipOff}`}>Indonesia</button>
            </div>
          </Field>
          <Field label="Nama proyek">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "url" ? link?.title || "Judul video" : fileTitle || "Nama proyek"} maxLength={120} className={input} />
          </Field>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={submit}
          className="mt-auto flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : null} Buat proyek clipping <ArrowRight className="size-4" />
        </button>
      </section>
    </div>
  );
}
