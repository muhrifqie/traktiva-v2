"use client";

import { Fragment, useTransition } from "react";
import Link from "next/link";
import { Captions, Check, Clapperboard, Eye, Loader2, MoreHorizontal, Pencil, RotateCcw, SpellCheck, Square, Wand2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { STAGE_LABEL, type ClipStage } from "@/lib/clipping/shared";
import { cancelStage, startStage } from "../actions";
import { elapsed } from "../parts";
import type { ClipView, WorkspaceProject } from "../types";
import { WriterMenu, writerLabel } from "./writer-picker";

// The project in one bar: its three steps (Transkrip → Pilih clip → Render), each a word and a number, and one
// button that always names the next thing to do. "Edit clip" opens the clip editor; what is needed now and then
// (the AI that picks, picking again, a new transcript) waits in "⋯". While a step runs, it says what it is doing and
// for how long, and the button becomes "Batalkan".

const btn = "flex h-8 shrink-0 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";
const primary = "flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60";

export function Pipeline({ p, clips, cues, now, pending, note, onRender, onResults }: { p: WorkspaceProject; clips: ClipView[]; cues: number; now: number; pending: boolean; note: string | null; onRender: () => void; onResults: () => void }) {
  const [, start] = useTransition();
  const go = (stage: ClipStage) =>
    start(async () => {
      try {
        await startStage(p.id, stage);
        window.dispatchEvent(new Event("traktiva:status")); // the status bar reads again right away
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal memulai");
      }
    });
  const stop = async () => {
    if (!(await confirmDialog({ title: "Batalkan proses ini?", description: "Transkrip dan clip yang sudah ada tetap disimpan.", confirmLabel: "Batalkan", danger: true }))) return;
    start(async () => {
      try {
        await cancelStage(p.id);
        window.dispatchEvent(new Event("traktiva:status"));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal membatalkan");
      }
    });
  };
  const again = async (stage: "pilih" | "transkrip" | "koreksi") => {
    const ask =
      stage === "pilih"
        ? { title: "Pilih clip lagi dengan AI?", description: `AI menambah kandidat baru (${writerLabel(p.writer)}). Clip yang sudah ada tidak dihapus.`, confirmLabel: "Pilih lagi" }
        : stage === "koreksi"
          ? { title: "Koreksi subtitle dengan AI?", description: `AI (${writerLabel(p.writer)}) membetulkan nama, istilah, dan ejaan di seluruh transkrip; waktunya tetap. Daftar nama penting bisa diisi di editor clip → Subtitle.`, confirmLabel: "Koreksi" }
          : { title: "Buat ulang transkrip?", description: "Transkrip dibuat lagi dari awal (lalu dikoreksi AI). Clip yang sudah ada tidak dihapus.", confirmLabel: "Buat ulang" };
    if (await confirmDialog(ask)) go(stage);
  };

  const running = p.status === "running";
  const hasText = !!p.engineId;
  const toRender = clips.filter((c) => c.selected && c.status !== "done").length;
  const selected = clips.filter((c) => c.selected).length;
  const done = clips.filter((c) => c.status === "done").length;
  const next: ClipStage | "hasil" = !hasText ? "transkrip" : !clips.length ? "pilih" : toRender ? "render" : "hasil";

  const steps: { stage: ClipStage; title: string; sub: string; done: boolean }[] = [
    { stage: "transkrip", title: "Transkrip", done: hasText, sub: hasText ? `${cues} baris` : "belum" },
    { stage: "pilih", title: "Pilih clip", done: clips.length > 0, sub: clips.length ? `${clips.length} clip` : "belum" },
    { stage: "render", title: "Render", done: selected > 0 && toRender === 0, sub: clips.length ? `${done}/${selected} jadi` : "belum" },
  ];
  const action: Record<typeof next, { icon: LucideIcon; label: string; run: () => void; off?: boolean }> = {
    transkrip: { icon: Captions, label: "Buat transkrip", run: () => go("transkrip") },
    pilih: { icon: Wand2, label: "Pilih clip dengan AI", run: () => go("pilih") },
    render: { icon: Clapperboard, label: note ?? `Render ${toRender} clip`, run: onRender, off: !!note },
    hasil: { icon: Eye, label: "Lihat hasil", run: onResults },
  };
  const a = action[next];

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-3 py-2">
      <ol className="flex min-w-0 flex-1 items-center gap-2" aria-label="Langkah proyek">
        {steps.map((s, i) => {
          const on = running && (p.stage === s.stage || (s.stage === "transkrip" && p.stage === "koreksi") || (s.stage === "pilih" && p.stage === "broll")); // correction and B-roll show on the step they belong to
          const isNext = !running && next === s.stage;
          return (
            <Fragment key={s.stage}>
              {i > 0 ? <li aria-hidden className={`h-px w-4 shrink-0 sm:w-6 ${steps[i - 1].done ? "bg-status-ok/50" : "bg-border"}`} /> : null}
              <li className={`flex min-w-0 items-center gap-2 ${on ? "flex-1" : "shrink-0"}`} aria-current={on || isNext ? "step" : undefined}>
                <span
                  className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-semibold ${
                    on ? "bg-primary/15 text-brand-light" : s.done ? "bg-status-ok/15 text-status-ok" : isNext ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {on ? <Loader2 className="size-3 animate-spin" /> : s.done ? <Check className="size-3" /> : i + 1}
                </span>
                <span className="min-w-0 truncate text-xs">
                  <span className={s.done || on || isNext ? "font-medium" : "text-muted-foreground"}>{s.title}</span>{" "}
                  <span className="text-muted-foreground">
                    {on ? [p.progress ?? `${STAGE_LABEL[s.stage]}…`, p.startedAt ? elapsed(now - p.startedAt / 1000) : ""].filter(Boolean).join(" · ") : s.sub}
                  </span>
                </span>
              </li>
            </Fragment>
          );
        })}
      </ol>

      <div className="ml-auto flex items-center gap-2">
        {clips.length ? (
          <Link href={`/clipping/${p.id}/clip/${(clips.find((c) => c.selected) ?? clips[0]).id}`} title="Atur gambar, judul, subtitle, dan potongan tiap clip" className={btn}>
            <Pencil className="size-3.5" /> Edit clip
          </Link>
        ) : null}
        {running ? (
          <button type="button" onClick={() => void stop()} className={`${btn} border-destructive/40 text-destructive hover:bg-destructive/10`}>
            <Square className="size-3" /> Batalkan
          </button>
        ) : (
          <button type="button" disabled={pending || a.off} onClick={a.run} title={next === "pilih" ? `AI: ${writerLabel(p.writer)} (ganti di menu ⋯)` : undefined} className={next === "hasil" ? btn : primary}>
            {a.off ? <Loader2 className="size-3.5 animate-spin" /> : <a.icon className="size-3.5" />} {a.label}
          </button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger aria-label="Pilihan lain" className={`${btn} px-2`}>
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <WriterMenu projectId={p.id} value={p.writer} disabled={running || pending} />
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={running || pending || !hasText || !clips.length} onClick={() => void again("pilih")}>
              <Wand2 className="size-4" /> Pilih clip lagi dengan AI
            </DropdownMenuItem>
            <DropdownMenuItem disabled={running || pending || !hasText} onClick={() => void again("koreksi")}>
              <SpellCheck className="size-4" /> Koreksi subtitle dengan AI
            </DropdownMenuItem>
            <DropdownMenuItem disabled={running || pending || !hasText} onClick={() => void again("transkrip")}>
              <RotateCcw className="size-4" /> Buat ulang transkrip
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
