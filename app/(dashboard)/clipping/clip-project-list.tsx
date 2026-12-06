"use client";

import { useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, Clock, Film, FolderOpen, Link2, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clock, STAGE_LABEL } from "@/lib/clipping/shared";
import { mediaUrl } from "@/lib/media-url";
import { deleteClipProject, openFolder } from "./actions";
import { Thumb, elapsed, useNow } from "./parts";
import type { ClipProjectView } from "./types";

const STATUS = {
  draft: { icon: Clock, label: "Draf", cls: "text-muted-foreground" },
  running: { icon: Loader2, label: "Diproses", cls: "text-status-progress" },
  done: { icon: CheckCircle2, label: "Selesai", cls: "text-status-ok" },
  failed: { icon: CircleAlert, label: "Perlu dicek", cls: "text-destructive" },
} as const;

export function ClipProjectList({ projects }: { projects: ClipProjectView[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const working = projects.some((p) => p.status === "running");

  // a running project reports through its row, so the cards follow it while the list is open
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [working, router]);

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
  const remove = async (p: ClipProjectView) => {
    if (!(await confirmDialog({ title: `Hapus "${p.title}"?`, description: "Clip dan folder proyeknya di perangkat ikut dihapus. Video aslinya tidak dihapus.", danger: true }))) return;
    run(() => deleteClipProject(p.id), "Proyek dihapus");
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {projects.map((p) => (
        <Card key={p.id} p={p} busy={pending} onOpen={() => run(() => openFolder(p.id))} onRemove={() => void remove(p)} />
      ))}
    </div>
  );
}

function Card({ p, busy, onOpen, onRemove }: { p: ClipProjectView; busy: boolean; onOpen: () => void; onRemove: () => void }) {
  const now = useNow(p.status === "running");
  const s = STATUS[p.status];
  const isLink = /^https?:\/\//.test(p.source);
  const running = p.status === "running";
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-ring/40">
      <Link href={`/clipping/${p.id}`} className="relative grid aspect-video place-items-center overflow-hidden bg-muted" aria-label={`Buka ${p.title}`}>
        {p.thumb ? (
          <Thumb src={mediaUrl(p.thumb)} alt="" className="size-full object-cover" />
        ) : (
          <span className="grid size-full place-items-center text-muted-foreground">{isLink ? <Link2 className="size-6" /> : <Film className="size-6" />}</span>
        )}
        {/* a card being worked on stays readable: the thumbnail dims and says what is going on */}
        {running ? (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/60 px-4 text-center text-white">
            <span className="flex items-center gap-1.5 text-xs font-medium">
              <Loader2 className="size-3.5 animate-spin" /> {p.stage ? STAGE_LABEL[p.stage] : "Memproses"}
            </span>
            <span className="truncate font-mono text-[11px] tabular-nums opacity-90">
              {p.progress ?? "menyiapkan…"}
              {p.startedAt ? ` · ${elapsed(now - p.startedAt / 1000)}` : ""}
            </span>
          </span>
        ) : (
          <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
            <s.icon className="size-3" /> {s.label}
          </span>
        )}
        {p.duration ? <span className="absolute right-2 bottom-2 rounded bg-black/60 px-1.5 text-[10px] font-medium text-white">{clock(p.duration)}</span> : null}
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Menu proyek clipping"
          className="absolute top-1.5 right-1.5 z-10 grid size-7 place-items-center rounded-md bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100"
        >
          <MoreHorizontal className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onClick={onOpen}>
            <FolderOpen className="size-4" /> Buka folder
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" disabled={running || busy} onClick={onRemove}>
            <Trash2 className="size-4" /> Hapus
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Link href={`/clipping/${p.id}`} className="space-y-0.5 p-2.5">
        <p className="truncate text-xs font-medium">{p.title}</p>
        <p className="truncate text-[11px] text-muted-foreground">
          {isLink ? p.source.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] : p.source.split("/").pop()} · {p.clips} clip
          {p.selected !== p.clips ? ` · ${p.selected} dipilih` : ""}
          {p.done ? ` · ${p.done} jadi` : ""}
          {!p.engineId ? " · belum ditranskrip" : ""}
        </p>
        <p className={`truncate text-[11px] ${s.cls}`}>{p.error ?? p.updated}</p>
      </Link>
    </article>
  );
}
