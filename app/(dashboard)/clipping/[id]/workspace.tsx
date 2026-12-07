"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleAlert, Film, FolderOpen, Link2, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { canPreview, CLIP_PLATFORM_LABEL, lengthLabel } from "@/lib/clipping/shared";
import { mediaUrl } from "@/lib/media-url";
import { addClip, deleteClipProject, openFolder } from "../actions";
import { Thumb, useNow } from "../parts";
import { ClipList } from "./clip-list";
import { Pipeline } from "./pipeline";
import { Results } from "./results";
import { SourcePlayer, usePlayer, type Span } from "./source-player";
import { drawAndRender } from "./render-client";
import { Transcript } from "./transcript";
import type { ClipView, WorkspaceProject } from "../types";

const btn = "flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium disabled:opacity-60";

// The whole project on one screen: the page itself does not scroll (from xl up); the transcript, the candidates and
// the results each scroll inside their own panel. Below xl the panels stack and the page scrolls as usual.
// The height comes from the window (the dashboard's own safe area less its vertical padding): the column pages sit
// in grows with their content, so a page can only be "as tall as the window" by saying so itself.
const screen = "xl:h-[calc(100svh-var(--titlebar-height)-var(--header-height)-var(--statusbar-height)-3rem)] xl:min-h-[40rem]";

export function ClipWorkspace({ project: p, clips }: { project: WorkspaceProject; clips: ClipView[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const player = usePlayer();
  const now = useNow(p.status === "running");
  const [range, setRange] = useState<Span>({ start: 0, end: 0 }); // what "Awal" and "Akhir" marked
  const [tab, setTab] = useState<"clips" | "transcript" | "results">(() => (!clips.length && p.cues.length ? "transcript" : "clips"));
  const [note, setNote] = useState<string | null>(null); // what the Render button is busy with

  const renderAll = () =>
    start(async () => {
      try {
        await drawAndRender(p, clips, setNote);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal memulai render");
      } finally {
        setNote(null);
      }
    });

  useEffect(() => {
    if (p.status !== "running") return;
    const t = setInterval(() => router.refresh(), 3000); // transcript, AI pick and render report through the project row
    return () => clearInterval(t);
  }, [p.status, router]);

  const run = (fn: () => Promise<unknown>, ok?: string) =>
    start(async () => {
      try {
        await fn();
        if (ok) toast.success(ok);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });
  const listenFrom = (t: number) => {
    player.seek(t);
    void player.video.current?.play().catch(() => {});
  };
  const add = () => {
    if (range.end - range.start < 1) return void toast.error("Clip minimal 1 detik: akhir harus setelah awal.");
    const { start: s, end: e } = range;
    run(async () => {
      await addClip({ projectId: p.id, start: s, end: e });
      setRange({ start: e, end: e }); // the next clip usually starts where this one ends
      setTab("clips");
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
  const thumb = p.thumb ? mediaUrl(p.thumb) : null;
  const selected = clips.filter((c) => c.selected).length;
  const done = clips.filter((c): c is ClipView & { video: string } => c.status === "done" && !!c.video);
  const busy = p.status === "running";

  return (
    <div className={`flex min-h-0 flex-col gap-3 overflow-visible xl:min-h-0 xl:gap-3 xl:overflow-hidden ${screen}`}>
      <header className="flex shrink-0 items-center gap-3">
        <Link href="/clipping" className={`${btn} border bg-card hover:bg-accent`}>
          <ArrowLeft className="size-4" /> Clipping
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base leading-tight font-semibold tracking-tight">{p.title}</h1>
          <p className="truncate text-xs text-muted-foreground">
            {isLink ? p.source.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] : p.source.split("/").pop()} · {p.duration ? lengthLabel(p.duration) : "durasi belum diketahui"} · dibuat {p.created}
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
            <DropdownMenuItem variant="destructive" disabled={busy} onClick={() => void removeProject()}>
              <Trash2 className="size-4" /> Hapus proyek
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {p.status === "failed" && p.error ? (
        <p role="alert" className="flex shrink-0 items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/8 px-3.5 py-2.5 text-[13px]">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span className="min-w-0">
            <span className="font-medium">Tahap terakhir gagal. </span>
            {p.error}
          </span>
        </p>
      ) : null}

      <Pipeline p={p} clips={clips} cues={p.cues.length} now={now} pending={pending} note={note} onRender={() => void renderAll()} onResults={() => setTab("results")} />

      <div className="grid min-h-0 gap-3 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] xl:grid-rows-1">
        <section className="flex min-h-0 flex-col rounded-xl border bg-card p-3">
          {previewable ? (
            <SourcePlayer
              player={player}
              src={mediaUrl(p.source)}
              poster={thumb && !isLink ? thumb : undefined}
              duration={p.duration}
              clips={clips}
              span={range}
              busy={pending}
              onMark={setRange}
              onAdd={add}
            />
          ) : (
            // not downloaded yet, or a format the player cannot play: the thumbnail stands in for the video
            <div className="relative grid aspect-video w-full shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed bg-muted/40 p-6 text-center text-xs text-muted-foreground">
              {thumb ? <Thumb src={thumb} alt="" className="absolute inset-0 size-full object-cover" /> : null}
              {thumb ? <span className="absolute inset-0 bg-black/60" /> : null}
              <span className="relative space-y-1">
                {thumb ? null : isLink ? <Link2 className="mx-auto block size-6" /> : <Film className="mx-auto block size-6" />}
                <span className={`block ${thumb ? "text-white" : ""}`}>
                  {busy && p.stage === "transkrip" && p.progress
                    ? `${p.progress}…`
                    : isLink
                      ? "Video diunduh otomatis saat transkrip dibuat, lalu bisa diputar di sini."
                      : "Format ini tidak bisa diputar di sini. Videonya tetap bisa ditranskrip dan dipotong lewat transkrip."}
                </span>
              </span>
            </div>
          )}
        </section>

        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
          <div role="tablist" aria-label="Clip proyek" className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
            {(
              [
                ["clips", "Kandidat clip", clips.length],
                ["transcript", "Transkrip", p.cues.length],
                ["results", "Hasil render", done.length],
              ] as const
            ).map(([id, label, n]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors ${tab === id ? "bg-primary/10 text-brand-light" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
              >
                {label} <span className="tabular-nums opacity-70">({n})</span>
              </button>
            ))}
            {tab === "clips" ? <span className="ml-auto hidden pr-2 text-[11px] text-muted-foreground 2xl:block">{selected} dipilih untuk render</span> : null}
          </div>
          {tab === "transcript" ? (
            <Transcript cues={p.cues} now={player.now} onPick={listenFrom} />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {tab === "clips" ? (
                <ClipList projectId={p.id} clips={clips} onSeek={listenFrom} hasTranscript={!!p.engineId} picking={busy && p.stage === "pilih"} />
              ) : (
                <Results clips={done} platform={CLIP_PLATFORM_LABEL[p.options.platforms[0]] ?? p.options.platforms[0]} hasCandidates={clips.length > 0} />
              )}
            </div>
          )}
        </section>
      </div>

    </div>
  );
}
