// Models the Claude Code CLI on this PC can be asked for (`--model`). Aliases, so they follow the newest version
// of each family; the CLI runs on the owner's own Claude login (subscription), not on an API key.
// No imports: the settings page, the pickers and the server all use it.

export const CLAUDE_MODELS = [
  { id: "sonnet", label: "Sonnet", note: "Seimbang · disarankan" },
  { id: "opus", label: "Opus", note: "Paling teliti · kuota lebih banyak" },
  { id: "fable", label: "Fable", note: "Keluarga Fable terbaru" },
  { id: "haiku", label: "Haiku", note: "Paling cepat & hemat" },
] as const;

/** The models offered for an agent: the Claude Code CLI itself; its wrappers (claude-glm…) and Codex choose their own. */
export const cliModels = (id: string) => (id === "claude" ? CLAUDE_MODELS : []);

/** "cli:claude@opus" → { id: "claude", model: "opus" }. */
export function parseCliPick(pick: string) {
  const [id, model] = pick.slice(4).split("@");
  return { id: id ?? "", model: model || undefined };
}
