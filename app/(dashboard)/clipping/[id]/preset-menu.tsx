"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bookmark, BookmarkPlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { confirmDialog } from "@/components/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ClipPreset, ClipStyle } from "@/lib/clipping/shared";
import { deleteClipPreset, saveClipPreset } from "../actions";

// Saved looks: the subtitles, the hook card, the watermark, the bar and the layout of a clip under a name, ready for
// any clip of any project on this PC. Where the picture sits is not saved: that belongs to one clip.

const btn = "flex h-9 shrink-0 items-center gap-1.5 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50";

export function PresetMenu({ presets, style, disabled, onApply }: { presets: ClipPreset[]; style: ClipStyle; disabled: boolean; onApply: (p: ClipPreset) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  const save = () =>
    start(async () => {
      try {
        const p = await saveClipPreset(name, style);
        toast.success(`Preset “${p.name}” disimpan`);
        setNaming(false);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Preset gagal disimpan");
      }
    });
  const remove = async (p: ClipPreset) => {
    if (!(await confirmDialog({ title: `Hapus preset “${p.name}”?`, description: "Clip yang sudah memakainya tidak berubah.", danger: true }))) return;
    start(async () => {
      try {
        await deleteClipPreset(p.id);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Gagal");
      }
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={disabled} className={btn} title="Simpan atau pakai gaya yang tersimpan">
          <Bookmark className="size-3.5" /> Preset
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-[11px]">Pakai untuk clip ini</DropdownMenuLabel>
            {presets.length ? (
              presets.map((p) => (
                <DropdownMenuItem key={p.id} onClick={() => onApply(p)}>
                  <Bookmark className="size-4" /> {p.name}
                </DropdownMenuItem>
              ))
            ) : (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">Belum ada preset. Simpan gaya clip ini dulu.</p>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => {
              setName("");
              setNaming(true);
            }}
          >
            <BookmarkPlus className="size-4" /> Simpan gaya ini sebagai preset…
          </DropdownMenuItem>
          {presets.length ? (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <Trash2 className="size-4" /> Hapus preset
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-56">
                {presets.map((p) => (
                  <DropdownMenuItem key={p.id} variant="destructive" onClick={() => void remove(p)}>
                    {p.name}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={naming} onOpenChange={setNaming}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Simpan sebagai preset</DialogTitle>
            <DialogDescription>Subtitle, kartu judul, watermark, bilah progres, dan cara mengisi layar dari clip ini disimpan. Preset dengan nama sama diganti.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="space-y-4"
          >
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              placeholder="mis. Lorong Gelap · horor"
              list="clip-preset-names"
              className="h-9 w-full rounded-lg border bg-background px-3 text-[13px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
            />
            <datalist id="clip-preset-names">
              {presets.map((p) => (
                <option key={p.id} value={p.name} />
              ))}
            </datalist>
            <DialogFooter>
              <button type="button" onClick={() => setNaming(false)} className={btn}>
                Batal
              </button>
              <button type="submit" disabled={pending || !name.trim()} className={`${btn} border-transparent bg-primary text-primary-foreground hover:bg-primary/90`}>
                {pending ? <Loader2 className="size-3.5 animate-spin" /> : null} Simpan
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
