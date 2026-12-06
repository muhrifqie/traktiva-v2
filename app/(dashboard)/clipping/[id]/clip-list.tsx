"use client";

import { useTransition } from "react";
import { Check, CircleAlert, MoreHorizontal, Pencil, Sparkles, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { clock } from "@/lib/clipping/shared";
import { deleteClip, setClipSelected } from "../actions";
import type { ClipView } from "../types";

// The candidates of a project: what AI proposed and what the user cut by hand. Checked ones go into the next render.

export function ClipList({ clips, onSeek, onEdit, hasTranscript }: { clips: ClipView[]; onSeek: (t: number) => void; onEdit: (c: ClipView) => void; hasTranscript: boolean }) {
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
          <button
            type="button"
            onClick={() => onSeek(c.start)}
            title="Dengar dari awal clip ini"
            className="shrink-0 rounded-md border bg-card px-2 py-1 font-mono text-xs tabular-nums hover:bg-accent"
          >
            {clock(c.start)}–{clock(c.end)}
          </button>
          <span className="w-10 shrink-0 text-[11px] tabular-nums text-muted-foreground">{Math.round(c.end - c.start)} dtk</span>
          <span className="min-w-0 flex-1">
            <button type="button" onClick={() => onSeek(c.start)} className="block w-full truncate text-left text-[13px] font-medium hover:underline" title={c.title}>
              {c.title}
            </button>
            {c.hook ? <span className="block truncate text-xs text-muted-foreground">{c.hook}</span> : null}
          </span>
          {c.status === "failed" ? (
            <span title={c.error ?? "Render clip ini gagal"} className="shrink-0">
              <CircleAlert className="size-4 text-destructive" aria-label="Render clip ini gagal" />
            </span>
          ) : null}
          <span className={`hidden shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium sm:inline-flex ${c.origin === "ai" ? "bg-primary/10 text-brand-light" : "bg-muted text-muted-foreground"}`}>
            {c.origin === "ai" ? (
              <>
                <Sparkles className="size-3" /> AI{c.score != null ? ` · ${Math.round(c.score * 10) / 10}` : ""}
              </>
            ) : (
              "Manual"
            )}
          </span>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Menu clip"
              className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground opacity-60 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[popup-open]:opacity-100"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => onEdit(c)}>
                <Pencil className="size-4" /> Ubah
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
      {clips.length === 0 ? (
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
