"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@/components/ui/dropdown-menu";
import type { WriterChoices } from "@/lib/writer";
import { CLAUDE_MODELS, parseCliPick } from "@/lib/writer-models";
import { setClipWriter, writerChoices } from "../actions";

// Which AI picks this project's clips, as a submenu of the project bar's "⋯" menu. It lists what is connected on
// this PC: the API from Pengaturan → Penulis AI with the models its provider offers now, ChatGPT, Gemini, and the AI
// agents installed here. "Ikuti Pengaturan" leaves it to Pengaturan. The choice belongs to the project and is saved at once.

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
  for (const x of c?.clis ?? [])
    out.push({ label: x.name, items: x.models.length ? x.models.map((m) => ({ value: `cli:${x.id}@${m.id}`, label: `${x.name} · ${m.label}` })) : [{ value: `cli:${x.id}`, label: x.name }] });
  if (value !== "default" && !out.some((g) => g.items.some((i) => i.value === value)))
    out.push({ label: c ? "Tidak tersambung" : "Tersimpan", items: [{ value, label: writerLabel(value) }] });
  return out;
}

/** The pick in a few words, without asking the server ("Ikuti Pengaturan", "glm-5.3-flash", "ChatGPT"). */
export function writerLabel(value: string) {
  if (value === "default") return "Ikuti Pengaturan";
  if (value === "chatgpt") return "ChatGPT";
  if (value === "gemini") return "Gemini";
  if (value.startsWith("cli:")) {
    const { id, model } = parseCliPick(value);
    const name = id === "claude" ? "Claude Code" : id === "codex" ? "Codex" : id;
    return model ? `${name} · ${CLAUDE_MODELS.find((m) => m.id === model)?.label ?? model}` : name;
  }
  return value.slice(value.indexOf(":") + 1) || value;
}

/** The list itself; mounted only while the submenu is open, so the models are asked for then, not with the page. */
function Choices({ projectId, value }: { projectId: number; value: string }) {
  const router = useRouter();
  const [c, setC] = useState<WriterChoices | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let current = true;
    writerChoices(false).then((x) => current && setC(x), () => {});
    return () => {
      current = false;
    };
  }, [projectId]);

  const reload = () => {
    setLoading(true);
    writerChoices(true)
      .then((x) => setC(x), (e) => toast.error(e instanceof Error ? e.message : "Gagal memuat daftar model"))
      .finally(() => setLoading(false));
  };
  const save = async (v: string) => {
    try {
      await setClipWriter(projectId, v);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menyimpan pilihan model");
    }
  };

  return (
    <>
      <DropdownMenuRadioGroup value={value} onValueChange={(v) => void save(String(v))}>
        {groupsOf(c, value).map((g) => (
          <div key={g.label}>
            <DropdownMenuLabel className="text-[11px]">{g.label}</DropdownMenuLabel>
            {g.items.map((i) => (
              <DropdownMenuRadioItem key={i.value} value={i.value} className="text-xs">
                {i.label}
              </DropdownMenuRadioItem>
            ))}
          </div>
        ))}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem closeOnClick={false} disabled={loading} onClick={reload} className="text-xs">
        <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> Muat ulang daftar model
      </DropdownMenuItem>
    </>
  );
}

export function WriterMenu({ projectId, value, disabled }: { projectId: number; value: string; disabled: boolean }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={disabled}>
        <Bot className="size-4" />
        <span className="min-w-0 flex-1">
          AI pemilih clip
          <span className="block truncate text-[11px] text-muted-foreground">{writerLabel(value)}</span>
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
        <Choices projectId={projectId} value={value} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
