"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { BROLL_SOURCES, type BrollSource } from "@/lib/clipping/shared";
import { hasPexelsKey, setPexelsKey, startAutoBroll } from "../actions";
import { chip, chipOff } from "./editor-ui";

// "Cari B-roll dengan AI": the owner ticks where the AI may look (each source is optional) and lets it work on this
// clip or every selected clip, in the background like a render. The choice of sources is remembered on this PC.

const KEY = "trk-clip-broll-sources";
const field = "h-8 w-full min-w-0 rounded-lg border bg-background px-2 text-xs outline-none focus:border-ring";

export function AutoBroll({ projectId, clipId, selected, busy, beforeStart }: { projectId: number; clipId: number; selected: number[]; busy: boolean; beforeStart: () => Promise<void> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [on, setOn] = useState<BrollSource[]>(["video", "stock"]);
  const [keySaved, setKeySaved] = useState<boolean | null>(null);
  const [key, setKey] = useState("");

  useEffect(() => {
    // the last choice (localStorage is browser-only) and whether a Pexels key is saved
    const t = setTimeout(() => {
      try {
        const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as BrollSource[] | null;
        if (Array.isArray(v) && v.length) setOn(v.filter((x) => BROLL_SOURCES.some((s) => s.id === x)));
      } catch {}
    }, 0);
    hasPexelsKey().then(setKeySaved, () => setKeySaved(false));
    return () => clearTimeout(t);
  }, []);

  const toggle = (id: BrollSource) => {
    const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
    setOn(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
  };
  const saveKey = () =>
    start(async () => {
      try {
        setKeySaved(await setPexelsKey(key));
        setKey("");
        toast.success("Kunci API Pexels disimpan");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal menyimpan kunci");
      }
    });
  const go = (clips: number[]) =>
    start(async () => {
      try {
        await beforeStart();
        await startAutoBroll(projectId, clips, on);
        window.dispatchEvent(new Event("traktiva:status"));
        router.refresh();
        toast.success("AI mulai mencari B-roll. Hasilnya muncul di timeline.");
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal memulai");
      }
    });

  const needsKey = on.includes("stock") && keySaved === false;
  return (
    <div className="space-y-2.5 rounded-lg border border-primary/30 bg-primary/5 p-2.5">
      <p className="flex items-center gap-1.5 text-xs font-semibold">
        <Sparkles className="size-3.5 text-brand-light" /> Cari B-roll dengan AI
      </p>
      <p className="text-[11px] leading-relaxed text-muted-foreground">AI membaca ucapan clip, memilih momen yang perlu diperlihatkan, lalu mencarinya dari sumber yang dicentang (berurutan). B-roll dari AI sebelumnya diganti; yang kamu pasang sendiri tetap.</p>
      <div className="space-y-1.5">
        {BROLL_SOURCES.map((s) => (
          <label key={s.id} className="flex cursor-pointer items-start gap-2 rounded-md px-1 py-0.5 hover:bg-accent/50">
            <input type="checkbox" checked={on.includes(s.id)} onChange={() => toggle(s.id)} className="mt-0.5 accent-[var(--color-primary)]" />
            <span className="min-w-0">
              <span className="block text-xs font-medium">{s.label}</span>
              <span className={`block text-[11px] leading-snug ${s.id === "news" ? "text-amber-600 dark:text-amber-300" : "text-muted-foreground"}`}>
                {s.id === "news" ? <TriangleAlert className="mr-1 inline size-3 align-[-2px]" /> : null}
                {s.note}
              </span>
            </span>
          </label>
        ))}
      </div>
      {on.includes("stock") ? (
        keySaved ? (
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <KeyRound className="size-3" /> Kunci Pexels tersimpan.
            <button type="button" onClick={() => setKeySaved(false)} className="underline underline-offset-2 hover:text-foreground">
              Ganti
            </button>
          </p>
        ) : (
          <form
            className="space-y-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) saveKey();
            }}
          >
            <div className="flex gap-1.5">
              <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="Kunci API Pexels" type="password" autoComplete="off" className={field} aria-label="Kunci API Pexels" />
              <button type="submit" disabled={pending || !key.trim()} className={`${chip} ${chipOff} shrink-0`}>
                Simpan
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">Gratis: daftar di pexels.com/api, salin kuncinya ke sini.</p>
          </form>
        )
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy || pending || !on.length || needsKey} onClick={() => go([clipId])} className="flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Clip ini
        </button>
        <button type="button" disabled={busy || pending || !on.length || needsKey || !selected.length} onClick={() => go(selected)} className={`${chip} ${chipOff}`}>
          Semua clip terpilih ({selected.length})
        </button>
      </div>
    </div>
  );
}
