import type { Clip, ClipProject } from "@/lib/db/schema";
import type { Cue } from "@/lib/clipping/srt";

// What the Clipping pages hand to the browser: plain rows, with dates already formatted.

export type ClipProjectView = Pick<ClipProject, "id" | "title" | "source" | "duration" | "status" | "stage" | "progress" | "error" | "engineId"> & {
  thumb: string | null; // the card's picture: a MEDIA_DIR-relative frame, or YouTube's thumbnail URL
  clips: number;
  selected: number;
  done: number;
  startedAt: number | null; // when the running stage began (ms)
  updated: string;
};

export type ClipView = Clip;

export type WorkspaceProject = Pick<ClipProject, "id" | "title" | "source" | "duration" | "options" | "status" | "stage" | "progress" | "error" | "engineId"> & {
  writer: string; // the saved model pick ("default" when none)
  created: string;
  startedAt: number | null;
  thumb: string | null;
  cues: Cue[];
};
