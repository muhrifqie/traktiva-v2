"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { clock } from "@/lib/clipping/shared";
import type { Cue } from "@/lib/clipping/srt";

/** The transcript under the player, in a list of its own that scrolls: click a line to hear it from there; search to find a moment by its words. */
export function Transcript({ cues, now, onPick }: { cues: Cue[]; now: number; onPick: (t: number) => void }) {
  const [q, setQ] = useState("");
  const list = useRef<HTMLUListElement | null>(null);
  const needle = q.trim().toLowerCase();
  const shown = needle ? cues.filter((c) => c.text.toLowerCase().includes(needle)) : cues;
  const active = needle ? -1 : cues.findIndex((c) => now >= c.start && now < c.end);

  useEffect(() => {
    // only this list moves (scrollIntoView would also move the page behind it)
    const el = list.current?.querySelector<HTMLElement>('[data-active="true"]');
    const box = list.current;
    if (!el || !box) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop; // where the line sits in the list
    if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top - box.clientHeight / 2;
  }, [active]);

  if (!cues.length) return null;
  return (
    <div className="flex min-h-24 shrink-0 flex-col gap-2 overflow-hidden rounded-xl border bg-background/40 p-3 xl:min-h-0">
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-[13px] font-medium">Transkrip</span>
        <span className="truncate text-[11px] text-muted-foreground">{cues.length} baris · klik baris untuk mendengar dari situ</span>
        <label className="ml-auto flex h-7 w-44 shrink-0 items-center gap-2 rounded-lg border bg-background px-2 focus-within:border-ring sm:w-56">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari kata…" className="w-full bg-transparent text-xs outline-none" />
        </label>
      </div>
      <ul ref={list} className="max-h-52 min-h-0 space-y-0.5 overflow-y-auto xl:max-h-none xl:flex-1">
        {shown.map((c) => {
          const on = cues.indexOf(c) === active;
          return (
            <li key={`${c.start}-${c.text}`}>
              <button
                type="button"
                data-active={on}
                onClick={() => onPick(c.start)}
                className={`flex w-full items-start gap-2.5 rounded-lg px-2 py-1 text-left text-xs hover:bg-accent ${on ? "bg-primary/10 text-foreground" : "text-muted-foreground"}`}
              >
                <span className="shrink-0 pt-px font-mono tabular-nums">{clock(c.start)}</span>
                <span className="min-w-0 flex-1 leading-relaxed">{c.text}</span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 ? <li className="px-2 py-3 text-center text-xs text-muted-foreground">Tidak ada baris yang cocok.</li> : null}
      </ul>
    </div>
  );
}
