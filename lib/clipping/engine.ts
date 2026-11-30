import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// AutoClip (github.com/zhouxiaoka/autoclip, MIT) is the engine behind the heavy parts of Clipping: download,
// transcript and render. Like the video engine (lib/flow2api.ts) users never configure it. Today it is found
// through the environment: AUTOCLIP_CLI = the `autoclip` program of an installed AutoClip, else `autoclip` on PATH.

export type ClipEngine = { state: "missing" } | { state: "ready"; version: string; exe: string } | { state: "broken"; exe: string; message: string };

const g = globalThis as unknown as { __clipEngine?: { at: number; result: ClipEngine } };

function locate(): string | null {
  if (process.env.AUTOCLIP_CLI) return process.env.AUTOCLIP_CLI;
  const name = process.platform === "win32" ? "autoclip.exe" : "autoclip";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** `autoclip --version`; a CLI that cannot start is reported broken, never "missing". */
function versionOf(exe: string): Promise<ClipEngine> {
  const { promise, resolve } = Promise.withResolvers<ClipEngine>();
  execFile(exe, ["--version"], { windowsHide: true, timeout: 20_000 }, (err, out) =>
    resolve(err ? { state: "broken", exe, message: String(err.message).split("\n")[0] } : { state: "ready", exe, version: out.trim() }),
  );
  return promise;
}

/** Find AutoClip and ask its version. Cached a minute: the pages poll it, and the CLI takes a moment to start. */
export async function clipEngine(): Promise<ClipEngine> {
  if (g.__clipEngine && Date.now() - g.__clipEngine.at < 60_000) return g.__clipEngine.result;
  const exe = locate();
  const result: ClipEngine = exe ? await versionOf(exe) : { state: "missing" };
  g.__clipEngine = { at: Date.now(), result };
  return result;
}
