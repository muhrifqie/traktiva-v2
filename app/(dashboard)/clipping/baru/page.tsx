import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { clipEngine } from "@/lib/clipping/engine";
import { EngineNote } from "../engine-note";
import { NewClipForm } from "./new-clip-form";

export const dynamic = "force-dynamic";

export default async function NewClipPage() {
  return (
    <>
      <PageHeader slug="clipping" desc="Masukkan video panjang; bagian terbaiknya dipilih dan dipotong jadi clip pendek.">
        <Link href="/clipping" className="flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3.5 text-[13px] font-medium hover:bg-accent">
          <ArrowLeft className="size-4" /> Kembali
        </Link>
      </PageHeader>
      <EngineNote engine={await clipEngine()} />
      <NewClipForm />
    </>
  );
}
