import { CircleAlert, CircleCheck, PackageOpen } from "lucide-react";
import type { ClipEngine } from "@/lib/clipping/engine";

/** What the Clipping pages say about AutoClip, the engine behind transcript, AI pick and render. */
export function EngineNote({ engine }: { engine: ClipEngine }) {
  if (engine.state === "ready") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-status-ok">
        <CircleCheck className="size-3.5 shrink-0" />
        Mesin clipping siap{engine.version ? ` · ${engine.version}` : ""}. Transkrip otomatis, pemilihan AI, dan render belum aktif di versi ini.
      </p>
    );
  }
  const missing = engine.state === "missing";
  return (
    <div className={`flex items-start gap-3 rounded-xl border p-3.5 ${missing ? "border-amber-500/30 bg-amber-500/8" : "border-destructive/30 bg-destructive/8"}`}>
      {missing ? <PackageOpen className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-300" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />}
      <div className="min-w-0 space-y-0.5">
        <p className="text-[13px] font-medium">{missing ? "Mesin clipping belum terpasang" : "Mesin clipping bermasalah"}</p>
        {missing ? (
          <>
            <p className="text-xs text-muted-foreground">
              Sumber dan pemilihan clip manual sudah bisa dipakai. Transkrip otomatis, pemilihan oleh AI, dan render aktif setelah AutoClip terpasang di perangkat ini.
            </p>
            {process.env.NODE_ENV === "development" ? (
              <p className="font-mono text-[11px] text-muted-foreground">
                Dev: arahkan variabel AUTOCLIP_CLI ke program <code>autoclip</code>, lalu mulai ulang server.
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">{engine.message}</p>
        )}
      </div>
    </div>
  );
}
