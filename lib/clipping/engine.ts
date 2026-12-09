import "server-only";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { DATA_DIR, db } from "@/lib/db";
import { clipProjects } from "@/lib/db/schema";
import { jobSignal, Cancelled } from "@/lib/jobs";
import type { ClipStage } from "@/lib/clipping/shared";

// AutoClip (github.com/zhouxiaoka/autoclip, MIT) is the engine behind the heavy parts of Clipping: download,
// transcript and render. Like the video engine (lib/flow2api.ts) it is the app's own: users never install or
// configure it, and the pages never mention it.

export type ClipEngine = { state: "missing" } | { state: "ready"; version: string; exe: string } | { state: "broken"; exe: string; message: string };

const g = globalThis as unknown as {
  __clipEngine?: { at: number; result: ClipEngine };
  __clipProcs?: Map<number, ChildProcess>;
  __clipProgress?: Map<number, { at: number; text: string }>;
};

export const CLIP_ENGINE_MISSING = "Komponen clipping belum siap di perangkat ini. Perbarui aplikasinya, lalu coba lagi.";

/** The Whisper model the engine transcribes with. "small" reads Indonesian far better than its default "base". */
const WHISPER_MODEL = "small";

const exeName = process.platform === "win32" ? "autoclip.exe" : "autoclip";

/** Where the app keeps the engine it downloaded for this device. */
const bundledExe = () => path.join(/* turbopackIgnore: true */ clipDataDir(), "runtime", process.platform === "win32" ? "Scripts" : "bin", exeName);

function locate(): string | null {
  // AUTOCLIP_CLI is a development hook (an AutoClip installed somewhere else); users never set it
  if (process.env.AUTOCLIP_CLI) return process.env.AUTOCLIP_CLI;
  if (fs.existsSync(bundledExe())) return bundledExe();
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const p = path.join(dir, exeName);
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

/** AutoClip's own folder (its database, the source it downloads, the Whisper model). */
export const clipDataDir = () => path.join(/* turbopackIgnore: true */ DATA_DIR, "autoclip");

/** The engine's own Python (it carries yt-dlp), when the engine sits where the app put it. */
export async function enginePython(): Promise<string | null> {
  const engine = await clipEngine();
  if (engine.state !== "ready") return null;
  const py = path.join(path.dirname(engine.exe), process.platform === "win32" ? "python.exe" : process.platform === "darwin" ? "../bin/python" : "python");
  return fs.existsSync(py) ? py : null;
}

/** The first run leaves AutoClip's model settings alone except for the Whisper model. */
async function seedSettings() {
  const file = path.join(/* turbopackIgnore: true */ clipDataDir(), "ai-model-settings.json");
  if (fs.existsSync(file)) return;
  await fsPromises.mkdir(clipDataDir(), { recursive: true });
  await fsPromises.writeFile(file, JSON.stringify({ transcription: { provider: "whisper_local", model: WHISPER_MODEL } }));
}

/** Windows starts the real Python process under a launcher, so the whole tree has to go. */
function killTree(child: ChildProcess) {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).unref();
  else child.kill("SIGTERM");
}

export type CliResult = { code: number; out: string; tail?: string[] };

async function readyEngine(): Promise<string> {
  const engine = await clipEngine();
  if (engine.state !== "ready") {
    if (engine.state === "broken") console.warn("[clipping] the engine cannot start:", engine.message);
    throw new Error(CLIP_ENGINE_MISSING);
  }
  return engine.exe;
}

/** One engine process for a clipping project: cancelling the project's job kills it. Its stdout is kept whole, the end of its stderr for the log. */
function runClipProcess(projectId: number, exe: string, args: string[], onStderr?: (chunk: string) => void): Promise<CliResult> {
  const signal = jobSignal();
  return new Promise<CliResult>((resolve, reject) => {
    if (signal?.aborted) return reject(new Cancelled()); // cancelled between the click and the start
    const child = spawn(exe, args, {
      windowsHide: true,
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    });
    (g.__clipProcs ??= new Map()).set(projectId, child);
    let out = "";
    let tail: string[] = []; // the engine's progress and errors go to stderr; the last lines explain a crash
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => (out += d));
    child.stderr.on("data", (d: string) => {
      tail = [...tail, ...d.split(/[\r\n]+/).map((l) => l.trim().slice(-300))].slice(-12);
      onStderr?.(d);
    });
    const stop = () => killTree(child);
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", (e) => {
      signal?.removeEventListener("abort", stop);
      console.warn("[clipping] the engine cannot start:", e.message);
      reject(new Error(CLIP_ENGINE_MISSING));
    });
    child.on("close", (code) => {
      signal?.removeEventListener("abort", stop);
      g.__clipProcs?.delete(projectId);
      if (signal?.aborted) return reject(new Cancelled());
      resolve({ code: code ?? 1, out, ...(code ? { tail } : {}) });
    });
  });
}

/** Run one AutoClip command (`autoclip <args>`; its stdout is one JSON document). */
export async function runClipCli(projectId: number, args: string[], onProgress?: (text: string) => void): Promise<CliResult> {
  const exe = await readyEngine();
  await seedSettings();
  let seen = ""; // the last of stderr, read for the download speed
  return runClipProcess(projectId, exe, ["--data-dir", clipDataDir(), ...args], (d) => {
    seen = (seen + d.replace(/\r/g, "\n")).slice(-400);
    // the engine reports every file it fetches, fragment by fragment, each from 0 to 100%: there is no honest
    // overall percentage in it, but the speed tells the card the download is alive
    const speed = seen.match(/at\s+([\d.]+)([KMGT]iB)\/s/);
    if (speed && onProgress) onProgress(`Mengunduh video · ${Number(speed[1]).toLocaleString("id-ID", { maximumFractionDigits: 1 })} ${speed[2]}/s`);
  });
}

/** A script run by the engine's own Python, which carries every library the engine needs. `onLine` gets what the script prints to stderr after "TRK ". */
export async function runClipPython<T extends object>(projectId: number, script: string, args: string[], onLine?: (line: string) => void): Promise<T> {
  const py = await enginePython();
  if (!py) throw new Error(CLIP_ENGINE_MISSING);
  const r = await runClipProcess(projectId, py, ["-u", "-c", script, ...args], (d) => {
    for (const m of d.replace(/\r/g, "\n").matchAll(/^TRK (.*)$/gm)) onLine?.(m[1].trim());
  });
  return engineResult<T>(r);
}

const lastProgress = (g.__clipProgress ??= new Map<number, { at: number; text: string }>());

/** Remember what the running stage is doing, for the card, the page and the status bar. A download line, which changes many times a second, is written at most every 1.5 s; any other line always is. */
export async function setClipProgress(id: number, text: string) {
  const last = lastProgress.get(id);
  const moving = (t: string) => t.startsWith("Mengunduh video ·");
  if (last && moving(last.text) && moving(text) && Date.now() - last.at < 1500) return;
  lastProgress.set(id, { at: Date.now(), text });
  await db.update(clipProjects).set({ progress: text }).where(eq(clipProjects.id, id));
}

/** A file the engine named, as long as it is inside its own folder. */
export function engineFile(file: unknown): string {
  const abs = path.resolve(String(file ?? ""));
  const root = path.resolve(clipDataDir());
  if (!file || (abs !== root && !abs.startsWith(root + path.sep))) throw new Error("Mesin clipping memberi lokasi file yang tidak dikenal.");
  return abs;
}

/** What the engine answered (its stdout is one JSON document). Its own error text may be Chinese: that stays in the log. */
export function engineResult<T extends object>({ code, out, tail }: CliResult): T {
  const r = out.trim().startsWith("{") ? (JSON.parse(out) as T & { ok?: boolean; error?: string }) : null;
  if (code === 0 && r && r.ok !== false) return r;
  throw new EngineFailure((r?.error ?? tail?.filter((l) => l.trim()).at(-1) ?? "exit " + code).trim().slice(0, 300));
}

/** The engine refused or crashed; `detail` is for the log, the message is for the user. */
export class EngineFailure extends Error {
  constructor(detail: string) {
    super(`Gagal memproses video. Coba lagi, dan pastikan videonya bisa dibuka.`);
    this.detail = detail;
  }
  detail: string;
}

/** The project is being worked on: its card and the page say what, from now on. */
export async function beginStage(id: number, stage: ClipStage) {
  lastProgress.delete(id);
  await db.update(clipProjects).set({ status: "running", stage, progress: null, stageDone: null, error: null, updatedAt: new Date() }).where(eq(clipProjects.id, id));
}

/** Run one stage in the project's job; a failure or a cancel ends up in the project's status, never unhandled. */
export async function runClipJob(id: number, fn: () => Promise<void>) {
  try {
    await fn();
    await db.update(clipProjects).set({ stage: null, progress: null }).where(eq(clipProjects.id, id));
  } catch (e) {
    const cancelled = e instanceof Cancelled;
    if (!cancelled) console.warn(`[clipping] project #${id} failed:`, e);
    await db
      .update(clipProjects)
      .set({ status: cancelled ? "draft" : "failed", stage: null, progress: null, stageDone: null, error: cancelled ? null : e instanceof Error ? e.message : String(e), updatedAt: new Date() })
      .where(eq(clipProjects.id, id));
  }
}

/** Server start: whatever was running when the app closed did not finish. */
export async function failInterruptedClips() {
  await db
    .update(clipProjects)
    .set({ status: "failed", stage: null, progress: null, stageDone: null, error: "Dihentikan: aplikasi ditutup saat proyek ini diproses. Jalankan ulang tahapnya." })
    .where(eq(clipProjects.status, "running"));
}
