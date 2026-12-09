import { inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { uploadJobs } from "@/lib/db/schema";

// For the desktop shell (electron/main.js): are there scheduled uploads waiting, and is one running right now?
// It keeps the PC awake while there is work and asks before quitting mid-upload. One count, no engine checks.
export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await db
    .select({ status: uploadJobs.status, n: sql<number>`count(*)` })
    .from(uploadJobs)
    .where(inArray(uploadJobs.status, ["queued", "uploading"]))
    .groupBy(uploadJobs.status);
  const of = (s: string) => Number(rows.find((r) => r.status === s)?.n ?? 0);
  return Response.json({ queued: of("queued"), uploading: of("uploading") });
}
