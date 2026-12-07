"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSettings, updateSettings } from "@/lib/settings";

const Defaults = z.object({
  title: z.string().max(100),
  description: z.string().max(5000),
  tags: z.string().max(500),
  visibility: z.enum(["public", "unlisted", "private"]),
  madeForKids: z.boolean(),
  aiContent: z.boolean(),
});

const Channel = z.number().int().positive();

const refresh = () => {
  revalidatePath("/youtube");
  revalidatePath("/youtube-channel");
  revalidatePath("/jadwal");
};

/** Save one channel's upload template (settings.json: survives refresh, restart and updates). */
export async function saveYouTubeUploadDefaults(input: z.input<typeof Defaults>, accountId: number) {
  const id = Channel.parse(accountId);
  updateSettings({ youtubeUploadByAccount: { ...getSettings().youtubeUploadByAccount, [id]: Defaults.parse(input) } });
  refresh();
}

/** The channel goes back to the general template. */
export async function resetYouTubeUploadFor(accountId: number) {
  const id = Channel.parse(accountId);
  const rest = { ...getSettings().youtubeUploadByAccount };
  delete rest[id];
  updateSettings({ youtubeUploadByAccount: rest });
  refresh();
}
