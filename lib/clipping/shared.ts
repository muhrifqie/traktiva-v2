// Clipping choices and small helpers shared by the server and the browser. The only import is a type.

import type { CaptionStyle } from "@/lib/edit";

export const CLIP_PLATFORMS = ["tiktok", "instagram_reels", "youtube_shorts"] as const;
export const CLIP_PLATFORM_LABEL: Record<(typeof CLIP_PLATFORMS)[number], string> = {
  tiktok: "TikTok",
  instagram_reels: "Instagram Reels",
  youtube_shorts: "YouTube Shorts",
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
  platforms: (typeof CLIP_PLATFORMS)[number][]; // where the clips go (all 9:16); the first one sets the render
  maxClips: number; // how many clips the planner may propose
  minSec: number; // clip length the planner aims for, in seconds
  maxSec: number;
  language: "auto" | "id"; // language of the AI's titles and captions: the video's own, or Indonesian
  writer?: string; // which AI picks the clips (lib/writer.ts WRITER_PICK); unset = whatever Pengaturan → Penulis AI says
  style?: ClipStyle; // how the clips are rendered; unset = DEFAULT_CLIP_STYLE
};

export const DEFAULT_CLIP_OPTIONS: ClipOptions = { platforms: ["tiktok"], maxClips: 10, minSec: 30, maxSec: 60, language: "auto" };

// ---- Style of the rendered clips. The picture is cut by the engine (layout, focus); the text on top of it — the
// hook card and the captions — is drawn by the app itself with the Studio editor's caption engine (lib/clipping/text.ts).

/** How the long video fills the 9:16 frame. */
export const CLIP_LAYOUTS = [
  { id: "crop", label: "Isi penuh", note: "Diperbesar sampai layar penuh; sisi kiri dan kanan terpotong" },
  { id: "blur", label: "Latar blur", note: "Video utuh di tengah, sisanya latar buram" },
  { id: "fit", label: "Utuh", note: "Video utuh di tengah dengan batas gelap di atas dan bawah" },
] as const;
export type ClipLayout = (typeof CLIP_LAYOUTS)[number]["id"];

export const CLIP_RESOLUTIONS = [
  { id: 1080, label: "1080 × 1920", note: "Paling tajam" },
  { id: 720, label: "720 × 1280", note: "File lebih kecil, lebih cepat diunggah" },
] as const;

/** Text drawn over a clip: one of the ready-made looks (lib/clipping/text.ts) plus whatever was fine-tuned. */
export type ClipText = { on: boolean; look: string; style: CaptionStyle };

export type ClipStyle = {
  layout: ClipLayout;
  focus: number; // 0–100, left to right: where the picture looks (the "crop" layout)
  resolution: (typeof CLIP_RESOLUTIONS)[number]["id"];
  title: ClipText & { sec: number }; // the clip's hook, from the start of the clip
  subtitle: ClipText & { words: number }; // the transcript, in short captions
};


export const CLIP_STAGES = ["transkrip", "pilih", "render"] as const;
export type ClipStage = (typeof CLIP_STAGES)[number];
/** What the project is doing while `stage` is set. */
export const STAGE_LABEL: Record<ClipStage, string> = {
  transkrip: "Membuat transkrip",
  pilih: "AI memilih bagian terbaik",
  render: "Memotong dan merender clip",
};

/** The YouTube video id inside a link (watch, shorts, live, youtu.be), if it is one. */
export const videoIdOf = (text: string) => text.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{11})/)?.[1] ?? null;
/** YouTube's sharpest thumbnail of that video. */
export const youTubeThumb = (url: string) => {
  const id = videoIdOf(url);
  return id ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : null;
};
/** Video formats AutoClip takes. */
export const SOURCE_EXTENSIONS = [".mp4", ".webm", ".mov", ".mkv", ".avi"] as const;
/** Formats the app's own player plays. AVI only renders, it cannot be previewed. */
export const canPreview = (source: string) => /\.(mp4|webm|mov|mkv)$/i.test(source);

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
