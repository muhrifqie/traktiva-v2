import Link from "next/link";
import { Plus, Scissors } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { clipEngine } from "@/lib/clipping/engine";
import { listClipProjects } from "@/lib/clipping/projects";
import { canPreview } from "@/lib/clipping/shared";
import { ClipProjectList } from "./clip-project-list";
import { EngineNote } from "./engine-note";

export const dynamic = "force-dynamic";

const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta" });
const primary = "flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-medium text-primary-foreground hover:bg-primary/90";

export default async function ClippingPage() {
  const [rows, engine] = await Promise.all([listClipProjects(), clipEngine()]);
  return (
    <>
      <PageHeader slug="clipping">
        <Link href="/clipping/baru" className={primary}>
          <Plus className="size-4" /> Clipping baru
        </Link>
      </PageHeader>
      <EngineNote engine={engine} />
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
          projects={rows.map((p) => ({
            id: p.id,
            title: p.title,
            source: p.source,
            preview: canPreview(p.source) ? p.source : null,
            duration: p.duration,
            status: p.status,
            error: p.error,
            clips: p.clips,
            selected: p.selected,
            done: p.done,
            updated: fmt.format(p.updatedAt),
          }))}
        />
      )}
    </>
  );
}
