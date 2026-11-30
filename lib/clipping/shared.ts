// Clipping choices and small helpers shared by the server and the browser. No imports.

export const CLIP_PLATFORMS = ["tiktok", "instagram_reels", "youtube_shorts"] as const;
export const CLIP_PLATFORM_LABEL: Record<(typeof CLIP_PLATFORMS)[number], string> = {
  tiktok: "TikTok",
  instagram_reels: "Instagram Reels",
  youtube_shorts: "YouTube Shorts",
};

/** AutoClip's built-in caption styles. */
export const CLIP_TEMPLATES = ["classic", "editorial", "street", "news", "cinema"] as const;
export const CLIP_TEMPLATE_LABEL: Record<(typeof CLIP_TEMPLATES)[number], string> = {
  classic: "Klasik",
  editorial: "Majalah",
  street: "Street",
  news: "Berita",
  cinema: "Sinema",
};

/** Clip lengths the planner aims for. */
export const CLIP_LENGTHS = [
  { minSec: 15, maxSec: 30, label: "15–30 detik" },
  { minSec: 30, maxSec: 60, label: "30–60 detik" },
  { minSec: 45, maxSec: 90, label: "45–90 detik" },
] as const;

/** How many clips one project may end up with (an AutoClip render takes at most 20). */
export const CLIP_COUNTS = [5, 10, 15, 20] as const;

export type ClipOptions = {
  platforms: (typeof CLIP_PLATFORMS)[number][]; // where the clips go (all 9:16)
  template: (typeof CLIP_TEMPLATES)[number]; // caption style of the render
  maxClips: number; // how many clips the planner may propose
  minSec: number; // clip length the planner aims for, in seconds
  maxSec: number;
  language: "auto" | "id"; // transcript language
};

export const DEFAULT_CLIP_OPTIONS: ClipOptions = { platforms: ["tiktok"], template: "classic", maxClips: 10, minSec: 30, maxSec: 60, language: "auto" };

/** Video formats AutoClip takes. */
export const SOURCE_EXTENSIONS = [".mp4", ".webm", ".mov", ".mkv", ".avi"] as const;
/** MP4 and WebM also play in the app's own player; the others only after AutoClip converted them. */
export const canPreview = (source: string) => /\.(mp4|webm)$/i.test(source);

/** 95 → "1:35", 3725 → "1:02:05" (hours only when needed). */
export const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

/** "1:35", "95" or "1:02:05.5" → seconds; null when it is not a time. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(t);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

/** 90 → "1:30", 5400 → "1 jam 30 mnt". */
export const lengthLabel = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h) return `${h} jam${m ? ` ${m} mnt` : ""}`;
  return sec < 600 ? clock(sec) : `${m} mnt`;
};
