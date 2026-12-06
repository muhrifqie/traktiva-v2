"use client";

import { Copy, Download } from "lucide-react";
import { toast } from "sonner";
import { clock } from "@/lib/clipping/shared";
import { mediaUrl } from "@/lib/media-url";
import type { ClipView } from "../types";

const btn = "grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground";

type Done = ClipView & { video: string };

/** The rendered clips, as a wall of 9:16 cards. */
export function Results({ clips, platform, hasCandidates }: { clips: Done[]; platform: string; hasCandidates: boolean }) {
  if (!clips.length) {
    return (
      <div className="grid place-items-center gap-1.5 rounded-xl border border-dashed px-6 py-10 text-center">
        <p className="text-sm font-medium">Belum ada clip yang dirender</p>
        <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
          {hasCandidates ? "Klik “Render” di atas; hasilnya muncul di sini dan di Galeri." : "Tambahkan kandidat clip dulu; clip terpilih dipotong jadi video 9:16 dengan caption dan cover."}
        </p>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
      {clips.map((c) => (
        <li key={c.id} className="min-w-0 space-y-1">
          <video src={mediaUrl(c.video)} poster={c.cover ? mediaUrl(c.cover) : undefined} controls preload="metadata" className="aspect-[9/16] w-full rounded-lg bg-black" />
          <p className="truncate text-xs font-medium" title={c.title}>
            {c.title}
          </p>
          <div className="flex items-center gap-1">
            <span className="min-w-0 flex-1 truncate font-mono text-[10px] tabular-nums text-muted-foreground">
              {clock(c.start)}–{clock(c.end)} · {platform}
            </span>
            {c.caption ? (
              <button
                type="button"
                title="Salin caption dan tag"
                aria-label={`Salin caption ${c.title}`}
                onClick={() => void navigator.clipboard.writeText([c.caption, ...c.tags.map((t) => `#${t}`)].join(" ")).then(() => toast.success("Caption dan tag disalin"))}
                className={btn}
              >
                <Copy className="size-3.5" />
              </button>
            ) : null}
            <a href={`${mediaUrl(c.video)}?download`} title="Simpan video" aria-label={`Simpan video ${c.title}`} className={btn}>
              <Download className="size-3.5" />
            </a>
          </div>
        </li>
      ))}
    </ul>
  );
}
