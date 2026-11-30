"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleAlert, Clock, Film, FolderOpen, Link2, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clock } from "@/lib/clipping/shared";
import { mediaUrl } from "@/lib/media-url";
import { deleteClipProject, openFolder } from "./actions";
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
      {projects.map((p) => {
        const s = STATUS[p.status];
        const isLink = /^https?:\/\//.test(p.source);
        return (
          <article key={p.id} className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-colors hover:border-ring/40">
            <Link href={`/clipping/${p.id}`} className="relative grid aspect-video place-items-center overflow-hidden bg-muted" aria-label={`Buka ${p.title}`}>
              {p.preview ? (
                <video src={`${mediaUrl(p.preview)}#t=1`} muted preload="metadata" className="size-full object-cover" />
              ) : (
                <span className="grid size-full place-items-center text-muted-foreground">{isLink ? <Link2 className="size-6" /> : <Film className="size-6" />}</span>
              )}
              <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-medium text-white">
                <s.icon className={`size-3 ${p.status === "running" ? "animate-spin" : ""}`} /> {s.label}
              </span>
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
                <DropdownMenuItem onClick={() => run(() => openFolder(p.id))}>
                  <FolderOpen className="size-4" /> Buka folder
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" disabled={p.status === "running" || pending} onClick={() => void remove(p)}>
                  <Trash2 className="size-4" /> Hapus
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Link href={`/clipping/${p.id}`} className="space-y-0.5 p-2.5">
              <p className="truncate text-xs font-medium">{p.title}</p>
              <p className="truncate text-[11px] text-muted-foreground">
                {isLink ? "Link YouTube" : p.source.split("/").pop()} · {p.clips} clip
                {p.selected !== p.clips ? ` · ${p.selected} dipilih` : ""}
                {p.done ? ` · ${p.done} jadi` : ""}
              </p>
              <p className={`truncate text-[11px] ${s.cls}`}>{p.error ?? p.updated}</p>
            </Link>
          </article>
        );
      })}
    </div>
  );
}
