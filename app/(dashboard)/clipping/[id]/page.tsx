import { notFound } from "next/navigation";
import { loadWorkspace } from "./load";
import { ClipWorkspace } from "./workspace";

export const dynamic = "force-dynamic";

export default async function ClipProjectPage({ params }: PageProps<"/clipping/[id]">) {
  const w = await loadWorkspace(Number((await params).id));
  if (!w) notFound();
  return <ClipWorkspace project={w.project} clips={w.clips} />;
}
