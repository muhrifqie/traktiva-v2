"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { WriterChoices } from "@/lib/writer";
import { setClipWriter, writerChoices } from "../actions";

// Which AI picks this project's clips. It lists what is connected on this PC: the API from Pengaturan → Penulis AI
// with the models its provider offers now, ChatGPT, Gemini, and the AI agents installed here. "Bawaan" leaves it
// to Pengaturan. The choice belongs to the project and is saved as soon as it changes.

type Opt = { value: string; label: string };

/** Groups of options; the saved pick is always among them, even when what it names no longer answers. */
function groupsOf(c: WriterChoices | null, value: string) {
  const out: { label: string; items: Opt[] }[] = [{ label: "Bawaan", items: [{ value: "default", label: `Ikuti Pengaturan${c ? ` · ${c.current}` : ""}` }] }];
  if (c?.api) {
    const models = c.api.models && c.api.models.length ? c.api.models : [c.api.model]; // the provider silent: at least the saved model
    out.push({ label: c.api.name, items: models.map((m) => ({ value: `api:${m}`, label: m })) });
  }
  if (c?.chatgpt) out.push({ label: "ChatGPT", items: [{ value: "chatgpt", label: "ChatGPT (web)" }] });
  if (c?.gemini) out.push({ label: "Gemini", items: [{ value: "gemini", label: "Gemini · akun Google" }] });
  if (c?.clis.length) out.push({ label: "Di PC ini", items: c.clis.map((x) => ({ value: `cli:${x.id}`, label: x.name })) });
  if (value !== "default" && !out.some((g) => g.items.some((i) => i.value === value)))
    out.push({ label: c ? "Tidak tersambung" : "Tersimpan", items: [{ value, label: value.slice(value.indexOf(":") + 1) || value }] });
  return out;
}

export function WriterPicker({ projectId, value, disabled }: { projectId: number; value: string; disabled: boolean }) {
  const router = useRouter();
  const [c, setC] = useState<WriterChoices | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // the list arrives a moment after the page; until then the select only shows the saved pick
    let current = true;
    writerChoices(false).then(
      (x) => current && setC(x),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [projectId]);

  const load = () => {
    setLoading(true);
    writerChoices(true)
      .then(
        (x) => setC(x),
        (e) => toast.error(e instanceof Error ? e.message : "Gagal memuat daftar model"),
      )
      .finally(() => setLoading(false));
  };
  const save = async (v: string) => {
    setSaving(true);
    try {
      await setClipWriter(projectId, v);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan pilihan model");
    } finally {
      setSaving(false);
    }
  };

  const groups = groupsOf(c, value);
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
      <label className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 text-muted-foreground">Model</span>
        <select
          value={value}
          disabled={disabled || saving}
          onChange={(e) => void save(e.target.value)}
          title="AI yang memilih clip untuk proyek ini"
          className="h-8 w-full min-w-0 rounded-lg border bg-background px-2 text-xs outline-none focus:border-ring disabled:opacity-60"
        >
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.items.map((i) => (
                <option key={i.value} value={i.value}>
                  {i.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={disabled || loading || saving}
        onClick={load}
        title="Minta lagi daftar model terbaru dari penyedianya"
        className="grid size-8 place-items-center rounded-lg border bg-background text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
      >
        <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
      </button>
    </div>
  );
}
