import { loadCaptionFonts } from "@/lib/caption-fonts";
import { round2 } from "@/lib/edit";
import { clipLayers, clipSafe } from "@/lib/clipping/text";
import type { ClipStyle } from "@/lib/clipping/shared";
import type { Cue } from "@/lib/clipping/srt";
import type { CaptionOverlay } from "@/lib/editor";

// Browser only: a clip's text (hook card and captions) drawn as stills at the render size, the same code as the
// live preview (clip-stage.tsx). The page sends them to the server before the render starts; the job burns them in.

/** Every still drawn over a clip, in paint order, at the size the clip is rendered at (so the render does not have to shrink them). */
export async function drawClipOverlays(clip: { start: number; end: number; hook: string }, cues: Cue[], style: ClipStyle, platform: string): Promise<CaptionOverlay[]> {
  await loadCaptionFonts();
  const W = style.resolution, H = (W * 16) / 9;
  const full = document.createElement("canvas");
  full.width = W;
  full.height = H;
  const ctx = full.getContext("2d")!;
  return clipLayers(clip, cues, style, clipSafe(platform)).map((l) => {
    ctx.clearRect(0, 0, W, H);
    const box = l.draw(ctx, W, H);
    const crop = document.createElement("canvas");
    crop.width = Math.max(1, Math.round(box.w));
    crop.height = Math.max(1, Math.round(box.h));
    crop.getContext("2d")!.drawImage(full, box.x, box.y, box.w, box.h, 0, 0, crop.width, crop.height);
    return { start: round2(l.start), end: round2(l.end), x: box.x, y: box.y, w: box.w, h: box.h, anim: l.anim, out: !!l.out, png: crop.toDataURL("image/png") };
  });
}
