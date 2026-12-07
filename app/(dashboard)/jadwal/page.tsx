import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { and, asc, desc, eq, inArray, max, notInArray } from "drizzle-orm";
import { AutoRefresh } from "@/components/auto-refresh";
import { PageHeader } from "@/components/page-header";
import { db } from "@/lib/db";
import { accountPosts, accounts, planDrafts, showcaseProducts, uploadJobs, videoProjects } from "@/lib/db/schema";
import { provenHashtagsFor } from "@/lib/hashtags";
import { hookInsights } from "@/lib/insights";
import { projectName } from "@/lib/presets";
import { bestHours, MAX_PER_DAY, scheduleTips } from "@/lib/schedule-tips";
import { getSettings, pickActive, writingRules, youtubeUploadDefaults, youtubeUploadTemplates } from "@/lib/settings";
import { uploadLimitUntil } from "@/lib/youtube-limit";
import { MIN_GAP_MIN } from "@/lib/uploads";
import { listUploadable } from "./actions";
import { JadwalBoard } from "./board";
import { JadwalCalendar } from "./calendar";

export const dynamic = "force-dynamic";


const VERIFY_DAYS = 7; // older posts are not checked any more (no nagging forever)
const SYNC_MARGIN_MS = 60 * 60_000; // a profile sync this long after the post time should already list it

/**
 * A TikTok job marked posted that the last profile sync did not find: maybe still under review, private or removed
 * (request-time helper). YouTube jobs carry their video id from Studio, so they are never "missing".
 */
function notSeen(j: { status: string; postId: string | null; postedAt: Date | null }, platform: string, syncedAt: Date | null) {
  if (platform !== "tiktok" || j.status !== "done" || j.postId || !j.postedAt || !syncedAt) return false;
  const t = j.postedAt.getTime();
  return t > Date.now() - VERIFY_DAYS * 86_400_000 && syncedAt.getTime() > t + SYNC_MARGIN_MS;
}

export default async function JadwalPage({ searchParams }: { searchParams: Promise<{ project?: string; tampilan?: string; akun?: string; tanggal?: string; video?: string | string[] }> }) {
  const { project, tampilan, akun, tanggal, video } = await searchParams;
  const date = tanggal && /^\d{4}-\d{2}-\d{2}$/.test(tanggal) ? tanggal : null; // a day clicked in the calendar
  // Kalender by default; the list (with the scheduling form) when asked, or when coming from a project to schedule it
  const view = tampilan === "daftar" || project || akun || date || video ? "daftar" : "kalender";
  await hookInsights().catch(() => null); // links finished jobs to the TikTok post the profile sync found (postId)
  // every job still to upload (a long queue must show from today), plus the latest 150 finished ones
  const ACTIVE = ["queued", "uploading"] as const;
  const jobRows = (active: boolean) =>
    db
      .select({ job: uploadJobs, username: accounts.username, platform: accounts.platform, project: { title: videoProjects.title, presetId: videoProjects.presetId, product: videoProjects.product }, views: accountPosts.views })
      .from(uploadJobs)
      .innerJoin(accounts, eq(accounts.id, uploadJobs.accountId))
      .leftJoin(videoProjects, eq(videoProjects.id, uploadJobs.projectId))
      .leftJoin(accountPosts, and(eq(accountPosts.accountId, uploadJobs.accountId), eq(accountPosts.externalId, uploadJobs.postId)))
      .where(active ? inArray(uploadJobs.status, [...ACTIVE]) : notInArray(uploadJobs.status, [...ACTIVE]))
      .orderBy(desc(uploadJobs.scheduledAt))
      .limit(active ? 5000 : 150);
  const [jobs, social, videos, etalase, syncs] = await Promise.all([
    Promise.all([jobRows(true), jobRows(false)]).then(([a, b]) => [...a, ...b].sort((x, y) => y.job.scheduledAt.getTime() - x.job.scheduledAt.getTime())),
    db.select({ id: accounts.id, username: accounts.username, status: accounts.status, platform: accounts.platform, displayName: accounts.displayName, avatarUrl: accounts.avatarUrl }).from(accounts).where(inArray(accounts.platform, ["tiktok", "youtube", "instagram", "facebook"])),
    listUploadable(),
    // each account's affiliate showcase (synced in TikTok Shop): the product picker's options
    db
      .select({ accountId: showcaseProducts.accountId, productId: showcaseProducts.productId, title: showcaseProducts.title, price: showcaseProducts.price, stock: showcaseProducts.stock, inStock: showcaseProducts.inStock, hidden: showcaseProducts.hidden, cover: showcaseProducts.cover })
      .from(showcaseProducts)
      .orderBy(asc(showcaseProducts.position)),
    // last time a profile sync actually read this account's posts (a sync whose video list failed writes none)
    db.select({ accountId: accountPosts.accountId, at: max(accountPosts.updatedAt) }).from(accountPosts).groupBy(accountPosts.accountId),
  ]);
  const syncedAt = new Map(syncs.map((s) => [s.accountId, s.at]));
  const tiktok = social.filter((a) => a.platform === "tiktok");
  const youtube = social.filter((a) => a.platform === "youtube");
  const [tips, provenTags, limits] = await Promise.all([
    scheduleTips(tiktok.map((a) => a.id), MIN_GAP_MIN),
    provenHashtagsFor(tiktok.map((a) => a.id)),
    Promise.all(youtube.map(async (a) => [a.id, await uploadLimitUntil(a.id)] as const)),
  ]);
  const ytLimited = Object.fromEntries(limits.filter(([, u]) => u)) as Record<number, number>;
  // the Kalender: saved drafts, and each account's best hours for "Susun otomatis"
  const [plan, best] = view === "kalender"
    ? await Promise.all([
        db.select().from(planDrafts),
        Promise.all(social.map(async (a) => [a.id, (await bestHours(a.id)).hours.map((h) => h.hour)] as const)).then((l) => Object.fromEntries(l) as Record<number, number[]>),
      ])
    : [[], {}];

  const mapped = jobs.map((j) => ({ ...j.job, scheduledAt: j.job.scheduledAt.getTime(), postedAt: j.job.postedAt?.getTime() ?? null, createdAt: j.job.createdAt.getTime(), username: j.username, platform: j.platform, title: j.project?.presetId ? projectName(j.project as Parameters<typeof projectName>[0]) : null, views: j.views ?? null, notSeen: notSeen(j.job, j.platform, syncedAt.get(j.job.accountId) ?? null) }));

  return (
    <>
      <AutoRefresh seconds={30} />
      {/* the calendar fills the window with its own toolbar (calendar.tsx); the list keeps the page header */}
      {view === "daftar" && (
        <PageHeader slug="jadwal">
          <Link href="/jadwal" className="flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3.5 text-[13px] font-medium hover:bg-accent">
            <CalendarDays className="size-4" /> Lihat kalender
          </Link>
        </PageHeader>
      )}
      {view === "kalender" ? (
        <JadwalCalendar
          accounts={social.map((a) => ({ id: a.id, platform: a.platform, avatar: a.avatarUrl, active: a.status === "active", name: a.platform === "youtube" || a.platform === "facebook" ? a.displayName || a.username : `@${a.username}` }))}
          videos={videos.map((v) => ({ rel: v.video, title: v.judul ?? (v.label === "Video utama" ? v.title : `${v.title} · ${v.label}`), group: v.projectId === 0 ? "editor" : "proyek", source: v.source, order: v.order ?? v.video }))}
          sources={getSettings().calendarSources ?? {}}
          jobs={mapped.filter((j) => j.status !== "cancelled").map(({ id, scheduledAt, postedAt, status, accountId, video, label, title, videoTitle, caption, views, error, progress }) => ({ id, scheduledAt, postedAt, status, accountId, video, label, title, videoTitle, caption, views, error, progress }))}
          ytDefaults={youtubeUploadDefaults()}
          ytTemplates={youtubeUploadTemplates(youtube.map((a) => a.id))}
          initialDrafts={plan.map((d) => ({ id: d.id, rel: d.video, title: d.title, channelId: d.accountId, day: d.day, time: d.time }))}
          best={best}
        />
      ) : (
      <JadwalBoard
        jobs={mapped}
        accounts={social}
        ytDefaults={youtubeUploadDefaults()}
        ytTemplates={youtubeUploadTemplates(youtube.map((a) => a.id))}
        ytLimited={ytLimited}
        videos={videos}
        etalase={etalase}
        minGap={MIN_GAP_MIN}
        tips={tips}
        banned={writingRules().replace}
        maxPerDay={MAX_PER_DAY}
        initialProject={project ? Number(project) : null}
        initialDate={date}
        initialVideos={[video ?? []].flat()} // Galeri / Editor → Jadwalkan
        selectedAccountId={pickActive(social.filter((a) => a.status === "active"), akun)?.id ?? null}
        provenTags={provenTags}
      />
      )}
    </>
  );
}
