"use client";

import { useTransition } from "react";
import { ArrowRight, Captions, Check, Clapperboard, Loader2, Palette, RotateCcw, Sparkles, Square, Wand2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { STAGE_LABEL, type ClipStage } from "@/lib/clipping/shared";
import { clipStyleOf, styleSummary } from "@/lib/clipping/text";
import { cancelStage, startStage } from "../actions";
import { elapsed } from "../parts";
import type { ClipView, WorkspaceProject } from "../types";
import { WriterPicker } from "./writer-picker";

// One bar for the three things a project goes through (Transkrip → Pilih clip → Render): each with its state, and
// to the right what the next step needs (the model, the video style, the button). The step that makes sense to do
// next is the filled one; while one runs, its tile says what it is doing and the button becomes "Batalkan".

const btn = "flex h-8 shrink-0 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";
const primary = "border-transparent bg-primary text-primary-foreground hover:bg-primary/90";
const quiet = "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40";

export function Pipeline({ p, clips, cues, now, pending, note, onStyle, onRender }: { p: WorkspaceProject; clips: ClipView[]; cues: number; now: number; pending: boolean; note: string | null; onStyle: () => void; onRender: () => void }) {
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

  const running = p.status === "running";
  const toRender = clips.filter((c) => c.selected && c.status !== "done").length;
  const done = clips.filter((c) => c.status === "done").length;
  const ai = clips.filter((c) => c.origin === "ai").length;
  const next: ClipStage | null = !p.engineId ? "transkrip" : !clips.length ? "pilih" : toRender ? "render" : null;
  const steps: { stage: ClipStage; icon: LucideIcon; title: string; sub: string; done: boolean }[] = [
    { stage: "transkrip", icon: Captions, title: "Transkrip", done: !!p.engineId, sub: p.engineId ? `${cues} baris siap` : "Belum dibuat" },
    { stage: "pilih", icon: Sparkles, title: "Pilih clip", done: clips.length > 0, sub: clips.length ? `${clips.length} kandidat${ai ? ` · ${ai} dari AI` : ""}` : "Belum ada" },
    {
      stage: "render",
      icon: Clapperboard,
      title: "Render",
      done: clips.length > 0 && done === clips.length,
      sub: clips.length ? `${toRender} menunggu · ${done} jadi` : "Belum ada clip",
    },
  ];

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2">
      <ol className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Langkah proyek">
        {steps.map((s, i) => {
          const on = running && p.stage === s.stage;
          return (
            <li key={s.stage} className="flex min-w-0 items-center gap-1.5">
              {i > 0 ? <ArrowRight className="size-3.5 shrink-0 text-muted-foreground/60" /> : null}
              <div className={`flex min-w-0 items-center gap-2 rounded-xl border bg-card px-2.5 py-1.5 ${on ? "border-status-progress/50" : ""}`}>
                <span className={`grid size-6 shrink-0 place-items-center rounded-full ${s.done ? "bg-status-ok/15 text-status-ok" : on ? "bg-primary/15 text-brand-light" : "bg-muted text-muted-foreground"}`}>
                  {on ? <Loader2 className="size-3.5 animate-spin" /> : s.done ? <Check className="size-3.5" /> : <s.icon className="size-3.5" />}
                </span>
                <span className="min-w-0 truncate text-xs leading-tight">
                  <span className="font-medium">{s.title}</span>
                  {/* while it runs: what it is doing and for how long (the stage wrote its start into updated_at) */}
                  <span className="text-muted-foreground">
                    {" · "}
                    {on ? [p.progress ?? `${STAGE_LABEL[s.stage]}…`, p.startedAt ? elapsed(now - p.startedAt / 1000) : ""].filter(Boolean).join(" · ") : s.sub}
                  </span>
                </span>
                {s.stage === "transkrip" && p.engineId && !running ? (
                  <button type="button" disabled={pending} onClick={() => go("transkrip")} title="Buat ulang transkrip dari awal" className={quiet}>
                    <RotateCcw className="size-3.5" />
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <WriterPicker projectId={p.id} value={p.writer} disabled={running || pending || !p.engineId} />
        <button type="button" disabled={running || pending || !clips.length} onClick={onStyle} title="Gaya video clip" className={btn}>
          <Palette className="size-3.5" /> Gaya video
          <span className="hidden max-w-40 truncate text-[11px] font-normal text-muted-foreground xl:inline">
            {styleSummary(clipStyleOf(p.options))}
          </span>
        </button>
        {running ? (
          <button type="button" onClick={() => void stop()} className={`${btn} border-destructive/40 text-destructive hover:bg-destructive/10`}>
            <Square className="size-3" /> Batalkan
          </button>
        ) : (
          <>
            {p.engineId ? (
              <button type="button" disabled={pending || !p.engineId} onClick={() => go("pilih")} className={`${btn} ${next === "pilih" ? primary : ""}`}>
                <Wand2 className="size-3.5" /> {clips.length ? "Pilih lagi dengan AI" : "Pilih dengan AI"}
              </button>
            ) : null}
            {clips.length ? (
              <button type="button" disabled={pending || !!note || !toRender} title={!toRender ? "Semua clip terpilih sudah dirender" : undefined} onClick={onRender} className={`${btn} ${next === "render" ? primary : ""}`}>
                <Clapperboard className="size-3.5" /> {note ? <Loader2 className="size-3 animate-spin" /> : null} {note ?? (toRender ? `Render ${toRender} clip` : "Sudah dirender")}
              </button>
            ) : (
              <button type="button" disabled={pending} onClick={() => go("transkrip")} className={`${btn} ${primary}`}>
                <Captions className="size-3.5" /> Buat transkrip
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
