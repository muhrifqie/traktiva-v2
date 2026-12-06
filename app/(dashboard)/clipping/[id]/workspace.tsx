"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleAlert, Film, FolderOpen, Link2, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { canPreview, CLIP_PLATFORM_LABEL, lengthLabel } from "@/lib/clipping/shared";
import { clipStyleOf } from "@/lib/clipping/text";
import { mediaUrl } from "@/lib/media-url";
import { addClip, deleteClipProject, openFolder, saveClipText, startStage } from "../actions";
import { Thumb, useNow } from "../parts";
import { ClipEditor } from "./clip-editor";
import { ClipList } from "./clip-list";
import { Pipeline } from "./pipeline";
import { Results } from "./results";
import { SourcePlayer, usePlayer, type Span } from "./source-player";
import { StyleDialog } from "./style-dialog";
import { drawClipOverlays } from "./text-render";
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
  const [editing, setEditing] = useState<ClipView | null>(null);
  const [tab, setTab] = useState<"clips" | "results">("clips");
  const [styling, setStyling] = useState(false);
  const [note, setNote] = useState<string | null>(null); // what the Render button is busy with

  // "Render": the page draws each clip's text first (the same drawing as the live preview) and hands it to the
  // server; only then the job starts, and from there it runs on its own, page open or not.
  const renderAll = () =>
    start(async () => {
      const style = clipStyleOf(p.options);
      const todo = clips.filter((c) => c.selected && c.status !== "done");
      try {
        if (style.title.on || style.subtitle.on)
          for (const [i, c] of todo.entries()) {
            setNote(`Menggambar teks ${i + 1} dari ${todo.length}…`);
            await saveClipText(p.id, c.id, await drawClipOverlays(c, p.cues, style, p.options.platforms[0]));
          }
        await startStage(p.id, "render");
        window.dispatchEvent(new Event("traktiva:status"));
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

      <Pipeline p={p} clips={clips} cues={p.cues.length} now={now} pending={pending} note={note} onStyle={() => setStyling(true)} onRender={() => void renderAll()} />

      <div className="grid min-h-0 gap-3 xl:min-h-0 xl:flex-1 xl:grid-cols-2 xl:grid-rows-1">
        {/* from xl up the column is shared by a fixed ratio: the player (with its tools) 3 parts, the transcript 2 */}
        <section className="grid min-h-0 gap-2 rounded-xl border bg-card p-3 xl:grid-rows-[minmax(0,3fr)_minmax(6rem,2fr)]">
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
          <Transcript cues={p.cues} now={player.now} onPick={listenFrom} />
        </section>

        <section className="flex min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
          <div role="tablist" aria-label="Clip proyek" className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
            {(
              [
                ["clips", "Kandidat clip", clips.length],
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
            <span className="ml-auto hidden pr-2 text-[11px] text-muted-foreground sm:block">{selected} dipilih untuk render</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {tab === "clips" ? <ClipList clips={clips} onSeek={listenFrom} onEdit={setEditing} hasTranscript={!!p.engineId} /> : <Results clips={done} platform={CLIP_PLATFORM_LABEL[p.options.platforms[0]] ?? p.options.platforms[0]} hasCandidates={clips.length > 0} />}
          </div>
        </section>
      </div>

      {styling ? <StyleDialog p={p} clips={clips} done={done.length} onClose={() => setStyling(false)} /> : null}
      {editing ? <ClipEditor key={editing.id} clip={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}
