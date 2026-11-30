import { notFound } from "next/navigation";
import { clipEngine } from "@/lib/clipping/engine";
import { getClipProject, listClips } from "@/lib/clipping/projects";
import { EngineNote } from "../engine-note";
import { ClipWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });

export default async function ClipProjectPage({ params }: PageProps<"/clipping/[id]">) {
  const p = await getClipProject(Number((await params).id)).catch(() => null);
  if (!p) notFound();
  const [clips, engine] = await Promise.all([listClips(p.id), clipEngine()]);
  return (
    <div className="space-y-4">
      <EngineNote engine={engine} />
      <ClipWorkspace
        project={{ id: p.id, title: p.title, source: p.source, duration: p.duration, options: p.options, status: p.status, created: fmt.format(p.createdAt) }}
        clips={clips}
      />
    </div>
  );
}
