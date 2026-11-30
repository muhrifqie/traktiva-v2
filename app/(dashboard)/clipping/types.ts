import type { Clip, ClipProject } from "@/lib/db/schema";

// What the Clipping pages hand to the browser: plain rows, with dates already formatted.

export type ClipProjectView = Pick<ClipProject, "id" | "title" | "source" | "duration" | "status" | "error"> & {
  preview: string | null; // MEDIA_DIR-relative video when it plays in the app's player
  clips: number;
  selected: number;
  done: number;
  updated: string;
};

export type ClipView = Clip;

export type WorkspaceProject = Pick<ClipProject, "id" | "title" | "source" | "duration" | "options" | "status"> & { created: string };
