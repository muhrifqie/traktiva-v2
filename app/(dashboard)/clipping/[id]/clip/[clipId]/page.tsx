import { notFound } from "next/navigation";
import { loadWorkspace } from "../../load";
import { ClipStudio } from "../../clip-studio";

export const dynamic = "force-dynamic";

export default async function ClipEditorPage({ params }: PageProps<"/clipping/[id]/clip/[clipId]">) {
  const { id, clipId } = await params;
  const w = await loadWorkspace(Number(id));
  const clip = w?.clips.find((c) => c.id === Number(clipId));
  if (!w || !clip) notFound();
  return <ClipStudio key={clip.id} project={w.project} clips={w.clips} clip={clip} presets={w.presets} />;
}
