import { notFound } from "next/navigation";
import { clipThumb, getClipProject, listClips } from "@/lib/clipping/projects";
import { parseSrt } from "@/lib/clipping/srt";
import { ClipWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export default async function ClipProjectPage({ params }: PageProps<"/clipping/[id]">) {
  const p = await getClipProject(Number((await params).id)).catch(() => null);
  if (!p) notFound();
  const [clips, thumb] = await Promise.all([listClips(p.id), clipThumb(p)]);
  return (
    <ClipWorkspace
      project={{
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
      }}
      clips={clips}
    />
  );
}
