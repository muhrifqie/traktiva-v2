"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Film, FolderOpen, Link2, Loader2, MoreHorizontal, Pencil, Play, Plus, Scissors, Sparkles, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CLIP_PLATFORM_LABEL, CLIP_TEMPLATE_LABEL, canPreview, clock, lengthLabel } from "@/lib/clipping/shared";
import { mediaUrl } from "@/lib/media-url";
import { addClip, deleteClip, deleteClipProject, openFolder, setClipSelected } from "../actions";
import type { ClipView, WorkspaceProject } from "../types";
import { ClipEditor } from "./clip-editor";

const btn = "flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium disabled:opacity-60";

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold">
      <span className="grid size-5 place-items-center rounded-full bg-primary/15 text-[11px] font-semibold text-brand-light">{n}</span>
      {children}
    </h2>
  );
}

export function ClipWorkspace({ project: p, clips }: { project: WorkspaceProject; clips: ClipView[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const video = useRef<HTMLVideoElement | null>(null);
  const preview = useRef<number | null>(null); // end of the range "Putar cuplikan" is playing
  const [startAt, setStartAt] = useState<number | null>(null);
  const [endAt, setEndAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [editing, setEditing] = useState<ClipView | null>(null);

  const run = (fn: () => Promise<unknown>, ok?: string) =>
    start(async () => {
      try {
        await fn();
        if (ok) toast.success(ok);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });

  const onTime = () => {
    const v = video.current;
    if (!v) return;
    setNow(v.currentTime);
    if (preview.current != null && v.currentTime >= preview.current) {
      preview.current = null;
      v.pause();
    }
  };
  const playRange = () => {
    const v = video.current;
    if (!v || startAt == null || endAt == null) return;
    preview.current = endAt;
    v.currentTime = startAt;
    void v.play().catch(() => {
      preview.current = null;
    });
  };
  const add = () => {
    if (startAt == null || endAt == null) return void toast.error("Tandai dulu awal dan akhir clip di pemutar.");
    if (endAt - startAt < 1) return void toast.error("Clip minimal 1 detik: akhir harus setelah awal.");
    run(async () => {
      await addClip({ projectId: p.id, start: startAt, end: endAt });
      setStartAt(null);
      setEndAt(null);
    }, "Clip ditambahkan ke kandidat");
  };
  const removeProject = async () => {
    if (!(await confirmDialog({ title: `Hapus "${p.title}"?`, description: "Clip dan folder proyeknya di perangkat ikut dihapus. Video aslinya tidak dihapus.", danger: true }))) return;
    start(async () => {
      try {
        await deleteClipProject(p.id);
        router.push("/clipping");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });
  };

  const previewable = canPreview(p.source);
  const isLink = /^https?:\/\//.test(p.source);
  const selected = clips.filter((c) => c.selected).length;
  const done = clips.filter((c): c is ClipView & { video: string } => c.status === "done" && !!c.video);
  const o = p.options;
  const ready = startAt != null && endAt != null;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <Link href="/clipping" className={`${btn} border bg-card hover:bg-accent`}>
          <ArrowLeft className="size-4" /> Clipping
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold leading-tight tracking-tight">{p.title}</h1>
          <p className="truncate text-[13px] text-muted-foreground">
            {isLink ? p.source : p.source.split("/").pop()} · {p.duration ? lengthLabel(p.duration) : "durasi belum diketahui"} · dibuat {p.created}
          </p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Menu proyek" className={`${btn} border bg-card hover:bg-accent`}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => run(() => openFolder(p.id))}>
              <FolderOpen className="size-4" /> Buka folder
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" disabled={p.status === "running"} onClick={() => void removeProject()}>
              <Trash2 className="size-4" /> Hapus proyek
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <Step n={1}>Sumber</Step>
          {previewable ? (
            <video ref={video} src={`${mediaUrl(p.source)}#t=0.1`} controls onTimeUpdate={onTime} className="aspect-video w-full rounded-lg bg-black" />
          ) : (
            <div className="grid aspect-video place-items-center rounded-lg border border-dashed bg-muted/40 p-6 text-center text-xs text-muted-foreground">
              <span className="space-y-1">
                {isLink ? (
                  <>
                    <Link2 className="mx-auto block size-6" />
                    <span className="block">Video diunduh oleh mesin clipping saat transkrip dibuat.</span>
                  </>
                ) : (
                  <>
                    <Film className="mx-auto block size-6" />
                    <span className="block">Format ini tidak bisa diputar di sini. Pratinjau tersedia setelah mesin clipping mengonversinya.</span>
                  </>
                )}
              </span>
            </div>
          )}
          {previewable ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setStartAt(now)} className={`${btn} border bg-background hover:bg-accent`}>
                  Awal di sini <span className="font-mono text-xs tabular-nums text-muted-foreground">{clock(now)}</span>
                </button>
                <button type="button" onClick={() => setEndAt(now)} className={`${btn} border bg-background hover:bg-accent`}>
                  Akhir di sini <span className="font-mono text-xs tabular-nums text-muted-foreground">{clock(now)}</span>
                </button>
                <button
                  type="button"
                  disabled={!ready}
                  onClick={playRange}
                  title="Putar cuplikan terpilih"
                  aria-label="Putar cuplikan terpilih"
                  className="grid size-9 place-items-center rounded-lg border bg-background hover:bg-accent disabled:opacity-60"
                >
                  <Play className="size-4" />
                </button>
                <button type="button" disabled={pending || !ready} onClick={add} className={`${btn} ml-auto bg-primary text-primary-foreground hover:bg-primary/90`}>
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Tambah clip
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                {ready ? `Clip terpilih: ${clock(startAt)}–${clock(endAt)} (${Math.round(endAt - startAt)} detik)` : "Putar videonya, lalu tandai awal dan akhir clip dengan tombol di atas."}
              </p>
            </>
          ) : null}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">Platform</dt>
            <dd>{o.platforms.map((x) => CLIP_PLATFORM_LABEL[x]).join(", ")}</dd>
            <dt className="text-muted-foreground">Gaya caption</dt>
            <dd>{CLIP_TEMPLATE_LABEL[o.template]}</dd>
            <dt className="text-muted-foreground">Panjang clip</dt>
            <dd>
              {o.minSec}–{o.maxSec} detik · maksimal {o.maxClips} clip
            </dd>
            <dt className="text-muted-foreground">Bahasa</dt>
            <dd>{o.language === "id" ? "Indonesia" : "Otomatis"}</dd>
          </dl>
        </section>

        <section className="space-y-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Step n={2}>
              Kandidat <span className="font-normal text-muted-foreground">({clips.length})</span>
            </Step>
            <span className="text-xs text-muted-foreground">{selected} dipilih untuk render</span>
          </div>
          {clips.length === 0 ? (
            <div className="grid place-items-center gap-2 rounded-xl border border-dashed p-8 text-center">
              <Scissors className="size-6 text-muted-foreground" />
              <p className="text-sm font-medium">Belum ada clip</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                {previewable
                  ? "Putar videonya, tandai awal dan akhir bagian terbaik, lalu Tambah clip."
                  : isLink
                    ? "Kandidat dibuat oleh AI setelah mesin clipping mengunduh dan mentranskrip videonya."
                    : "Kandidat dibuat oleh AI setelah mesin clipping mentranskrip videonya."}{" "}
                Pemilihan otomatis oleh AI menyusul.
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {clips.map((c) => (
                <li key={c.id} className={`flex items-center gap-2.5 rounded-lg border bg-background/40 p-2.5 ${c.selected ? "" : "opacity-60"}`}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={c.selected}
                    aria-label={`${c.selected ? "Jangan render" : "Render"} ${c.title}`}
                    onClick={() => run(() => setClipSelected(c.id, !c.selected))}
                    className={`grid size-7 shrink-0 place-items-center rounded-md ${c.selected ? "bg-primary text-primary-foreground" : "border text-muted-foreground hover:bg-accent"}`}
                  >
                    {c.selected ? <Check className="size-4" /> : <Square className="size-3.5" />}
                  </button>
                  <button
                    type="button"
                    disabled={!previewable}
                    onClick={() => {
                      const v = video.current;
                      if (v) v.currentTime = c.start;
                    }}
                    title={previewable ? "Lompat ke awal clip" : "Pratinjau tidak tersedia untuk format ini"}
                    className="shrink-0 rounded px-1.5 py-0.5 font-mono text-xs tabular-nums hover:bg-accent disabled:opacity-50"
                  >
                    {clock(c.start)}–{clock(c.end)}
                  </button>
                  <span className="w-12 shrink-0 text-[11px] text-muted-foreground">{Math.round(c.end - c.start)} dtk</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{c.title}</span>
                    {c.hook ? <span className="block truncate text-xs text-muted-foreground">{c.hook}</span> : null}
                  </span>
                  <span
                    className={`hidden shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline-flex ${
                      c.origin === "ai" ? "bg-primary/10 text-brand-light" : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {c.origin === "ai" ? (
                      <>
                        <Sparkles className="size-3" /> AI
                      </>
                    ) : (
                      "Manual"
                    )}
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger aria-label="Menu clip" className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                      <MoreHorizontal className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                      <DropdownMenuItem onClick={() => setEditing(c)}>
                        <Pencil className="size-4" /> Ubah
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={async () => {
                          if (await confirmDialog({ title: `Hapus "${c.title}"?`, danger: true })) run(() => deleteClip(c.id), "Clip dihapus");
                        }}
                      >
                        <Trash2 className="size-4" /> Hapus
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="space-y-3 rounded-xl border bg-card p-4">
        <Step n={3}>
          Hasil <span className="font-normal text-muted-foreground">({done.length})</span>
        </Step>
        {done.length === 0 ? (
          <div className="grid place-items-center gap-2 rounded-xl border border-dashed p-8 text-center">
            <Scissors className="size-6 text-muted-foreground" />
            <p className="text-sm font-medium">Belum ada clip yang dirender</p>
            <p className="max-w-md text-xs text-muted-foreground">
              {clips.length
                ? `${selected} clip terpilih akan dipotong jadi video 9:16 dengan caption dan cover oleh mesin clipping.`
                : "Pilih kandidat clip dulu; clip terpilih dipotong jadi video 9:16 dengan caption dan cover oleh mesin clipping."}{" "}
              Render otomatis belum aktif di versi ini.
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {done.map((c) => (
              <li key={c.id} className="space-y-1.5 rounded-xl border bg-background/40 p-2.5">
                <video src={mediaUrl(c.video)} controls className="aspect-[9/16] w-full rounded-lg bg-black" />
                <p className="truncate text-xs font-medium">{c.title}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing ? <ClipEditor key={editing.id} clip={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
