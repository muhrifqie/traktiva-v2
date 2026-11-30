"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Film, FolderOpen, Link2, Loader2, Scissors } from "lucide-react";
import { toast } from "sonner";
import { CLIP_COUNTS, CLIP_LENGTHS, CLIP_PLATFORMS, CLIP_PLATFORM_LABEL, CLIP_TEMPLATES, CLIP_TEMPLATE_LABEL, DEFAULT_CLIP_OPTIONS, type ClipOptions } from "@/lib/clipping/shared";
import { createClip } from "../actions";

const input = "h-9 w-full rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";
const btn = "flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium disabled:opacity-60";
const chip = "flex h-8 items-center rounded-lg border px-3 text-xs font-medium transition-colors";
const chipOn = "border-primary/50 bg-primary/10 text-brand-light";
const chipOff = "bg-card text-muted-foreground hover:text-foreground";

const subscribe = () => () => {};
/** The desktop app exposes a file picker; plain browsers get the path field only. */
const useDesktop = () => useSyncExternalStore(subscribe, () => !!window.desktop?.pickVideoFile, () => false);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 sm:grid-cols-[150px_1fr] sm:items-center">
      <span className="text-[13px] font-medium">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

export function NewClipForm() {
  const router = useRouter();
  const desktop = useDesktop();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<"file" | "url">("file");
  const [path, setPath] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [platforms, setPlatforms] = useState<ClipOptions["platforms"]>([...DEFAULT_CLIP_OPTIONS.platforms]);
  const [length, setLength] = useState<(typeof CLIP_LENGTHS)[number]>(CLIP_LENGTHS[1]);
  const [maxClips, setMaxClips] = useState<number>(DEFAULT_CLIP_OPTIONS.maxClips);
  const [template, setTemplate] = useState<ClipOptions["template"]>(DEFAULT_CLIP_OPTIONS.template);
  const [language, setLanguage] = useState<ClipOptions["language"]>("auto");

  const fileTitle = path.split(/[\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "";
  const togglePlatform = (id: ClipOptions["platforms"][number]) => setPlatforms((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pick = async () => {
    const file = await window.desktop?.pickVideoFile?.();
    if (file) setPath(file);
  };
  const submit = () => {
    if (kind === "file" && !path.trim()) return void toast.error("Pilih file video dulu.");
    if (kind === "url" && !/^https?:\/\//.test(url.trim())) return void toast.error("Masukkan link video YouTube (diawali https://).");
    const name = title.trim() || (kind === "file" ? fileTitle : "Video YouTube");
    if (!name) return void toast.error("Isi judul proyeknya.");
    start(async () => {
      try {
        const { id } = await createClip({
          title: name,
          source: kind === "file" ? { kind, path } : { kind, url: url.trim() },
          options: { platforms, template, maxClips, minSec: length.minSec, maxSec: length.maxSec, language },
        });
        router.push(`/clipping/${id}`);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal membuat proyek");
      }
    });
  };

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-xl border bg-card p-4">
        <h2 className="text-sm font-semibold">Sumber</h2>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Jenis sumber">
          <button type="button" aria-pressed={kind === "file"} onClick={() => setKind("file")} className={`${chip} ${kind === "file" ? chipOn : chipOff}`}>
            <Film className="size-3.5" /> File di PC ini
          </button>
          <button type="button" aria-pressed={kind === "url"} onClick={() => setKind("url")} className={`${chip} ${kind === "url" ? chipOn : chipOff}`}>
            <Link2 className="size-3.5" /> Link YouTube
          </button>
        </div>
        {kind === "file" ? (
          <div className="space-y-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">Lokasi file video</span>
              <span className="flex gap-2">
                {desktop ? (
                  <button type="button" onClick={() => void pick()} className={`${btn} border bg-background hover:bg-accent`}>
                    <FolderOpen className="size-4" /> Pilih video…
                  </button>
                ) : null}
                <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="D:\Video\podcast.mp4" spellCheck={false} className={input} />
              </span>
            </label>
            <p className="text-xs text-muted-foreground">MP4, WebM, MOV, MKV, atau AVI. File tidak disalin kalau ada di drive yang sama dengan folder video Traktiva.</p>
          </div>
        ) : (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-muted-foreground">Link video YouTube</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" spellCheck={false} className={input} />
            <span className="block text-xs font-normal text-muted-foreground">Unduhan dan transkrip dikerjakan mesin clipping (AutoClip).</span>
          </label>
        )}
      </section>

      <section className="space-y-4 rounded-xl border bg-card p-4">
        <h2 className="text-sm font-semibold">Clip</h2>
        <Row label="Platform">
          {CLIP_PLATFORMS.map((id) => (
            <button key={id} type="button" aria-pressed={platforms.includes(id)} onClick={() => togglePlatform(id)} className={`${chip} ${platforms.includes(id) ? chipOn : chipOff}`}>
              {CLIP_PLATFORM_LABEL[id]}
            </button>
          ))}
        </Row>
        <Row label="Panjang clip">
          {CLIP_LENGTHS.map((l) => (
            <button key={l.label} type="button" aria-pressed={length === l} onClick={() => setLength(l)} className={`${chip} ${length === l ? chipOn : chipOff}`}>
              {l.label}
            </button>
          ))}
        </Row>
        <Row label="Jumlah maksimal">
          {CLIP_COUNTS.map((n) => (
            <button key={n} type="button" aria-pressed={maxClips === n} onClick={() => setMaxClips(n)} className={`${chip} ${maxClips === n ? chipOn : chipOff}`}>
              {n} clip
            </button>
          ))}
        </Row>
        <Row label="Gaya caption">
          {CLIP_TEMPLATES.map((id) => (
            <button key={id} type="button" aria-pressed={template === id} onClick={() => setTemplate(id)} className={`${chip} ${template === id ? chipOn : chipOff}`}>
              {CLIP_TEMPLATE_LABEL[id]}
            </button>
          ))}
        </Row>
        <Row label="Bahasa">
          <button type="button" aria-pressed={language === "auto"} onClick={() => setLanguage("auto")} className={`${chip} ${language === "auto" ? chipOn : chipOff}`}>Otomatis</button>
          <button type="button" aria-pressed={language === "id"} onClick={() => setLanguage("id")} className={`${chip} ${language === "id" ? chipOn : chipOff}`}>Indonesia</button>
        </Row>
      </section>

      <section className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
        <label className="min-w-56 flex-1 space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Judul proyek</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "file" ? fileTitle || "Nama proyek" : "Video YouTube"} maxLength={120} className={input} />
        </label>
        <button type="button" disabled={pending} onClick={submit} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Scissors className="size-4" />} Buat proyek clipping
        </button>
      </section>
    </div>
  );
}
