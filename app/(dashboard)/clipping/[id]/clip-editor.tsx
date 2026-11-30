"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { clock, parseClock } from "@/lib/clipping/shared";
import { updateClip } from "../actions";
import type { ClipView } from "../types";

const field = "h-9 w-full rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20";
const label = "block space-y-1 text-xs font-medium text-muted-foreground";
const btn = "flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-medium disabled:opacity-60";

/** Mounted per clip (keyed by its id), so the fields start from the clip and leave with it. */
export function ClipEditor({ clip, onClose }: { clip: ClipView; onClose: () => void }) {
  const router = useRouter();
  const [pending, transition] = useTransition();
  const [startText, setStartText] = useState(clock(clip.start));
  const [endText, setEndText] = useState(clock(clip.end));
  const [title, setTitle] = useState(clip.title);
  const [hook, setHook] = useState(clip.hook);
  const [coverTitle, setCoverTitle] = useState(clip.coverTitle);
  const [caption, setCaption] = useState(clip.caption);
  const [tags, setTags] = useState(clip.tags.join(", "));

  const save = () => {
    const start = parseClock(startText);
    const end = parseClock(endText);
    if (start == null || end == null) return void toast.error("Isi awal dan akhir clip dalam detik atau menit:detik (mis. 1:35).");
    transition(async () => {
      try {
        await updateClip(clip.id, {
          start,
          end,
          title: title.trim(),
          hook: hook.trim(),
          coverTitle: coverTitle.trim(),
          caption: caption.trim(),
          tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        });
        router.refresh();
        onClose();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal menyimpan");
      }
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ubah clip</DialogTitle>
          <DialogDescription>Teks ini dipakai saat render: judul dan hook tampil di awal video, caption dan tag jadi teks unggahannya.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="grid grid-cols-2 gap-3">
            <label className={label}>
              <span>Awal</span>
              <input value={startText} onChange={(e) => setStartText(e.target.value)} className={`${field} font-mono tabular-nums`} />
            </label>
            <label className={label}>
              <span>Akhir</span>
              <input value={endText} onChange={(e) => setEndText(e.target.value)} className={`${field} font-mono tabular-nums`} />
            </label>
          </div>
          <label className={label}>
            <span>Judul</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={field} />
          </label>
          <label className={label}>
            <span>Hook (kalimat pembuka di awal video)</span>
            <input value={hook} onChange={(e) => setHook(e.target.value)} maxLength={120} className={field} />
          </label>
          <label className={label}>
            <span>Judul cover</span>
            <input value={coverTitle} onChange={(e) => setCoverTitle(e.target.value)} maxLength={120} className={field} />
          </label>
          <label className={label}>
            <span>Tag (pisahkan dengan koma)</span>
            <input value={tags} onChange={(e) => setTags(e.target.value)} className={field} />
          </label>
          <label className={label}>
            <span>Caption</span>
            <textarea value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={2000} rows={4} className={`${field} h-auto min-h-24 resize-y py-2`} />
          </label>
          <DialogFooter>
            <button type="button" onClick={onClose} className={`${btn} border bg-background hover:bg-accent`}>Batal</button>
            <button type="submit" disabled={pending} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null} Simpan
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
