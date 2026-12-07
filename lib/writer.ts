import "server-only";
import { eq } from "drizzle-orm";
import { askChatGPT } from "@/lib/platforms/chatgpt";
import { askGemini } from "@/lib/platforms/gemini";
import { db } from "@/lib/db";
import { googleAccounts } from "@/lib/db/schema";
import { getSettings } from "@/lib/settings";
import { API_PRESETS, askApi, askCli, detectAgents, listApiModels } from "@/lib/writer-agents";
import { CLAUDE_MODELS, cliModels, parseCliPick } from "@/lib/writer-models";

// The "writer" (storyboard prompts, voice-over scripts, AI edits). Pengaturan → Penulis AI picks it: an AI agent on
// this PC (Claude Code, Codex…), an OpenAI-compatible API (Z.AI, Anthropic, Ollama…), or "auto" = ChatGPT web when an
// account is connected. Whatever fails falls back to ChatGPT, then Gemini, so production never stalls.
// Looking at images (product photos, generated frames) stays with Gemini (lib/platforms/gemini.ts).

export type WriterAnswer = { text: string; by: string };

export async function askWriter(geminiSessionKey: string, prompt: string): Promise<WriterAnswer> {
  const { writer: w, chatgpt: gpt } = getSettings();
  if (w?.mode === "cli" && w.cli) {
    const agent = (await detectAgents()).clis.find((a) => a.id === w.cli!.id);
    if (agent) {
      try {
        return { text: await askCli(agent, prompt, w.cli.model), by: agent.name };
      } catch (e) {
        console.warn(`[writer] ${agent.name} failed, falling back:`, e instanceof Error ? e.message : e);
      }
    } else console.warn(`[writer] agent "${w.cli.id}" is no longer installed, falling back`);
  }
  if (w?.mode === "api" && w.api) {
    try {
      return { text: await askApi(w.api, prompt), by: apiName(w.api.preset) };
    } catch (e) {
      console.warn("[writer] API failed, falling back:", e instanceof Error ? e.message : e);
    }
  }
  if (w?.mode !== "gemini" && gpt?.profileKey) {
    try {
      return { text: await askChatGPT(gpt.profileKey, prompt), by: "ChatGPT" };
    } catch (e) {
      console.warn("[writer] ChatGPT failed, falling back to Gemini:", e instanceof Error ? e.message : e);
    }
  }
  return { text: await askGemini(geminiSessionKey, prompt), by: "Gemini" };
}

const apiName = (preset: string) => API_PRESETS.find((p) => p.id === preset)?.name.split(" · ")[0] ?? "API";

/** A writer named for one job: "default" (whatever Pengaturan says), "api:<model>", "chatgpt", "gemini", "cli:<id>" or "cli:<id>@<model>". */
export const WRITER_PICK = /^(default|chatgpt|gemini|cli:[\w.-]{1,40}(@[\w.:-]{1,60})?|api:[\w.:@/+-]{1,80})$/;

/** The writers this PC can use right now, for a job's model picker: the API with the models its provider offers now. */
export async function writerChoices(fresh = false) {
  const { writer: w, chatgpt } = getSettings();
  const [agents, [gemini]] = await Promise.all([
    detectAgents(fresh),
    db.select({ id: googleAccounts.id }).from(googleAccounts).where(eq(googleAccounts.status, "active")).limit(1),
  ]);
  const keyed = !!w?.api && (!!w.api.apiKey || !!(w.api.apiKeyEnv && process.env[w.api.apiKeyEnv]) || /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(w.api.baseUrl)); // Ollama needs no key
  const api = keyed && w.api ? w.api : null;
  return {
    current: writerName(),
    api: api ? { name: apiName(api.preset), model: api.model, models: await listApiModels(api, fresh) } : null,
    chatgpt: !!chatgpt?.profileKey,
    gemini: !!gemini,
    clis: agents.clis.map(({ id, name }) => ({ id, name, models: cliModels(id).map((m) => ({ id: m.id, label: m.label })) })),
  };
}
export type WriterChoices = Awaited<ReturnType<typeof writerChoices>>;

/** Is this pick usable now? Throws the sentence for the user when it is not. */
export async function assertWriter(pick: string) {
  if (pick === "default") return;
  const c = await writerChoices();
  if (pick === "chatgpt" && !c.chatgpt) throw new Error("ChatGPT belum terhubung. Hubungkan di Pengaturan → Penulis AI, atau pilih model lain.");
  if (pick === "gemini" && !c.gemini) throw new Error("Belum ada akun Google aktif untuk Gemini. Tambahkan di Pengaturan, atau pilih model lain.");
  if (pick.startsWith("cli:") && !c.clis.some((x) => x.id === parseCliPick(pick).id)) throw new Error("Agen AI ini tidak lagi terpasang di PC ini. Pilih model lain.");
  if (pick.startsWith("api:") && !c.api) throw new Error("API AI belum diatur atau kuncinya kosong. Lengkapi di Pengaturan → Penulis AI, atau pilih model lain.");
}

/**
 * One named writer (WRITER_PICK). Unlike askWriter it never falls back to another one: a model the user picked has
 * to answer itself, or say why it did not.
 */
export async function askWriterAs(pick: string, prompt: string): Promise<WriterAnswer> {
  if (!WRITER_PICK.test(pick)) throw new Error("Pilihan model tidak dikenal.");
  if (pick === "default") return askWriter("", prompt);
  await assertWriter(pick);
  if (pick === "chatgpt") return { text: await askChatGPT(getSettings().chatgpt!.profileKey!, prompt), by: "ChatGPT" };
  if (pick === "gemini") {
    const g = await db.select().from(googleAccounts).where(eq(googleAccounts.status, "active")).get();
    return { text: await askGemini(g!.sessionKey, prompt), by: "Gemini" };
  }
  if (pick.startsWith("cli:")) {
    const want = parseCliPick(pick);
    const agent = (await detectAgents()).clis.find((a) => a.id === want.id);
    const model = want.model ?? (getSettings().writer?.cli?.id === agent!.id ? getSettings().writer?.cli?.model : undefined);
    return { text: await askCli(agent!, prompt, model), by: `${agent!.name}${model ? ` · ${model}` : ""}` };
  }
  const cfg = getSettings().writer?.api;
  const model = pick.slice(4);
  try {
    return { text: await askApi({ ...cfg!, model }, prompt), by: `${apiName(cfg!.preset)} · ${model}` };
  } catch (e) {
    throw new Error(`Model ${model} tidak bisa dipakai (${e instanceof Error ? e.message : "gagal menjawab"}). Pilih model lain di langkah "Pilih clip".`);
  }
}

/** Who writes now (labels in the UI). */
export function writerName() {
  const { writer: w, chatgpt } = getSettings();
  if (w?.mode === "cli" && w.cli) {
    const name = w.cli.id === "claude" ? "Claude Code" : w.cli.id === "codex" ? "Codex" : w.cli.id;
    const model = CLAUDE_MODELS.find((m) => m.id === w.cli!.model)?.label ?? w.cli.model;
    return model ? `${name} · ${model}` : name;
  }
  if (w?.mode === "api" && w.api) return `${apiName(w.api.preset)}${w.api.model ? ` · ${w.api.model}` : ""}`;
  if (w?.mode === "gemini") return "Gemini";
  return chatgpt?.profileKey ? "ChatGPT" : "Gemini";
}
