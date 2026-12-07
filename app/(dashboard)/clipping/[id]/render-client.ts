import { clipStyleFor, hasClipText } from "@/lib/clipping/text";
import { saveClipText, startStage } from "../actions";
import { drawClipOverlays } from "./text-render";
import type { ClipView, WorkspaceProject } from "../types";

/**
 * "Render": the page draws each waiting clip's text first (in that clip's own style, the same drawing as the live
 * preview) and hands it to the server; only then the job starts, and from there it runs on its own, page open or not.
 * A clip without text gets an empty set, so text from an earlier style is not burned in.
 */
export async function drawAndRender(p: Pick<WorkspaceProject, "id" | "options" | "cues">, clips: ClipView[], onNote: (note: string) => void) {
  const todo = clips.filter((c) => c.selected && c.status !== "done");
  for (const [i, c] of todo.entries()) {
    onNote(`Menggambar teks ${i + 1} dari ${todo.length}…`);
    const style = clipStyleFor(p.options, c);
    await saveClipText(p.id, c.id, hasClipText(style) ? await drawClipOverlays(c, p.cues, style, p.options.platforms[0]) : []);
  }
  await startStage(p.id, "render");
  window.dispatchEvent(new Event("traktiva:status"));
}
