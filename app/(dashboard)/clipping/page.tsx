import Link from "next/link";
import { Plus, Scissors } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { clipThumbs, listClipProjects } from "@/lib/clipping/projects";
import { ClipProjectList } from "./clip-project-list";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
const primary = "flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground hover:bg-primary/90";

export default async function ClippingPage() {
  const rows = await listClipProjects();
  const thumbs = await clipThumbs(rows);
  return (
    <>
      <PageHeader slug="clipping">
        <Link href="/clipping/baru" className={primary}>
          <Plus className="size-4" /> Clipping baru
        </Link>
      </PageHeader>
      {rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed p-10 text-center">
          <Scissors className="size-7 text-muted-foreground" />
          <p className="text-sm font-medium">Belum ada proyek clipping</p>
          <p className="max-w-sm text-xs text-muted-foreground">Masukkan video panjang (podcast, rekaman LIVE, review produk), lalu pilih bagian terbaiknya jadi clip pendek.</p>
          <div className="mt-2">
            <Link href="/clipping/baru" className={primary}>Buat clipping pertama</Link>
          </div>
        </div>
      ) : (
        <ClipProjectList
          projects={rows.map((p, i) => ({
            id: p.id,
            title: p.title,
            source: p.source,
            duration: p.duration,
            status: p.status,
            stage: p.stage,
            progress: p.progress,
            error: p.error,
            engineId: p.engineId,
            thumb: thumbs[i],
            clips: p.clips,
            selected: p.selected,
            done: p.done,
            // the stage wrote its start into updated_at; any later touch means nothing is running
            startedAt: p.status === "running" ? p.updatedAt.getTime() : null,
            updated: fmt.format(p.updatedAt),
          }))}
        />
      )}
    </>
  );
}
