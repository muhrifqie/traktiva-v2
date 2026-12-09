import "server-only";
import { clipThumb, getClipProject, listClips } from "@/lib/clipping/projects";
import { parseSrt } from "@/lib/clipping/srt";
import type { ClipPreset } from "@/lib/clipping/shared";
import { getSettings } from "@/lib/settings";
import type { ClipView, WorkspaceProject } from "../types";

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

/** A project and its clips as the workspace and the clip editor show them; null when there is no such project. */
export async function loadWorkspace(id: number): Promise<{ project: WorkspaceProject; clips: ClipView[]; presets: ClipPreset[] } | null> {
  const p = await getClipProject(id).catch(() => null);
  if (!p) return null;
  const [clips, thumb] = await Promise.all([listClips(p.id), clipThumb(p)]);
  return {
    project: {
      id: p.id,
      title: p.title,
      source: p.source,
      duration: p.duration,
      options: p.options,
      status: p.status,
      stage: p.stage,
      progress: p.progress,
      error: p.error,
      engineId: p.engineId,
      writer: p.options.writer ?? "default",
      thumb,
      // the stage wrote its start into updated_at
      startedAt: p.status === "running" ? p.updatedAt.getTime() : null,
      created: fmt.format(p.createdAt),
      cues: p.transcript ? parseSrt(p.transcript) : [],
    },
    clips,
    presets: getSettings().clipPresets ?? [],
  };
}
