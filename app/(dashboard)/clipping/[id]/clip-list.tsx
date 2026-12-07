"use client";

import { useTransition } from "react";
import Link from "next/link";
import { Check, CircleAlert, Loader2, MoreHorizontal, Pencil, Sparkles, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clipLength, clock } from "@/lib/clipping/shared";
import { deleteClip, setClipSelected } from "../actions";
import type { ClipView } from "../types";

// The candidates of a project: what AI proposed and what the user cut by hand. Checked ones go into the next render.

export function ClipList({ projectId, clips, onSeek, hasTranscript, picking }: { projectId: number; clips: ClipView[]; onSeek: (t: number) => void; hasTranscript: boolean; picking: boolean }) {
  const [, start] = useTransition();
  const change = (fn: () => Promise<unknown>, ok?: string) =>
    start(async () => {
      try {
        await fn();
        if (ok) toast.success(ok);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });

  return (
    <ul className="max-h-96 min-h-0 space-y-1.5 overflow-y-auto xl:max-h-none xl:flex-1">
      {clips.map((c) => (
        <li key={c.id} className={`group flex items-center gap-2.5 rounded-lg border bg-background/40 p-2 transition-opacity ${c.selected ? "" : "opacity-55"}`}>
          <button
            type="button"
            role="checkbox"
            aria-checked={c.selected}
            aria-label={`${c.selected ? "Jangan render" : "Render"} ${c.title}`}
            onClick={() => change(() => setClipSelected(c.id, !c.selected))}
            className={`grid size-7 shrink-0 place-items-center rounded-md transition-colors ${c.selected ? "bg-primary text-primary-foreground" : "border text-muted-foreground hover:bg-accent"}`}
          >
            {c.selected ? <Check className="size-4" /> : <Square className="size-3.5" />}
          </button>
          <span className="min-w-0 flex-1 space-y-1">
            <button type="button" onClick={() => onSeek(c.start)} className="block w-full truncate text-left text-[13px] leading-snug font-medium hover:underline" title={c.title}>
              {c.title}
            </button>
            <span className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
              <button
                type="button"
                onClick={() => onSeek(c.start)}
                title="Putar dari awal clip ini"
                className="shrink-0 rounded border bg-card px-1.5 py-px font-mono tabular-nums text-foreground hover:bg-accent"
              >
                {clock(c.start)}–{clock(c.end)}
              </button>
              <span className="shrink-0 tabular-nums">{Math.round(clipLength(c))} dtk</span>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-px text-[10px] font-medium ${c.origin === "ai" ? "bg-primary/10 text-brand-light" : "bg-muted"}`}>
                {c.origin === "ai" ? (
                  <>
                    <Sparkles className="size-3" /> AI{c.score != null ? ` · ${Math.round(c.score * 10) / 10}` : ""}
                  </>
                ) : (
                  "Manual"
                )}
              </span>
              {c.hook ? <span className="hidden min-w-0 truncate 2xl:block">{c.hook}</span> : null}
            </span>
          </span>
          {c.status === "failed" ? (
            <span title={c.error ?? "Render clip ini gagal"} className="shrink-0">
              <CircleAlert className="size-4 text-destructive" aria-label="Render clip ini gagal" />
            </span>
          ) : null}
          <Link href={`/clipping/${projectId}/clip/${c.id}`} title="Edit clip ini" aria-label={`Edit ${c.title}`} className="flex h-7 shrink-0 items-center gap-1 rounded-md border bg-background px-2 text-[11px] font-medium hover:bg-accent">
            <Pencil className="size-3" /> Edit
          </Link>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Menu clip"
              className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground opacity-60 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[popup-open]:opacity-100"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem render={<Link href={`/clipping/${projectId}/clip/${c.id}`} />}>
                <Pencil className="size-4" /> Buka di editor
              </DropdownMenuItem>
              <DropdownMenuItem
                variant="destructive"
                onClick={() => void (async () => {
                  if (await confirmDialog({ title: `Hapus "${c.title}"?`, danger: true })) change(() => deleteClip(c.id), "Clip dihapus");
                })()}
              >
                <Trash2 className="size-4" /> Hapus
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      ))}
      {clips.length === 0 && picking ? (
        <li className="grid place-items-center gap-1.5 rounded-xl border border-dashed px-6 py-8 text-center">
          <Loader2 className="size-5 animate-spin text-brand-light" />
          <p className="text-sm font-medium">AI sedang memilih clip</p>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">Biasanya kurang dari 1 menit. Sambil menunggu, kamu bisa menonton videonya atau membaca transkrip.</p>
        </li>
      ) : clips.length === 0 ? (
        <li className="grid place-items-center gap-1.5 rounded-xl border border-dashed px-6 py-8 text-center">
          <Square className="size-5 text-muted-foreground" />
          <p className="text-sm font-medium">Belum ada clip</p>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            {hasTranscript
              ? "Klik “Pilih dengan AI” untuk mengusulkan clip, atau tandai awal dan akhir di pemutar lalu “Tambah clip”."
              : "Tandai awal dan akhir di pemutar, lalu klik “Tambah clip”. Usulan dari AI tersedia setelah transkrip dibuat."}
          </p>
        </li>
      ) : null}
    </ul>
  );
}
