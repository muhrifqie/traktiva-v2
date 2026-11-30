# Clipping Video: rencana, progres, dan langkah lanjutan

> Diperbarui 1 Des 2026. Branch `rifq/clipping` (dari `rifq/admin-plus` @ `b065c4e`), **semua perubahan belum di-commit**.
> Dokumen ini untuk agent/developer yang melanjutkan: baca `CLAUDE.md` dan `docs/architecture.md` dulu (aturan tim), lalu ini.

## Tujuan

Fitur "auto clipping" di Traktiva: user memberi video panjang (file lokal atau link YouTube), bagian terbaiknya dipilih
(manual dulu, nanti oleh AI), lalu dipotong jadi clip 9:16 siap upload (caption Indonesia + cover), masuk Galeri, dan
bisa dijadwalkan lewat Kalender Upload dengan uploader Traktiva sendiri.

Di luar v1: rekaman LIVE (OBS/Twitch/Kick), Style Cloner AutoClip, template HTML/GSAP (butuh Chromium Playwright),
publish lewat AutoClip (Bilibili/Upload-Post), menyunting clip di Studio.

## Keputusan desain

| Keputusan | Pilihan | Alasan |
|---|---|---|
| Jalur AutoClip | Split tanpa-LLM: `ingest` (unduh + transkrip) → plan dari penulis AI Traktiva → `render` | Prompt AutoClip hanya menghasilkan Tionghoa/Inggris. Penulis AI Traktiva sudah ada (`lib/writer.ts`), `rulesPrompt()`/`applyRules()` berlaku, tanpa API key baru |
| Cara memanggil | CLI `autoclip`, satu proses per langkah, pin v1.6.4, tanpa fork | Kontrak publik CLI, tanpa Redis/server tambahan. Backend HTTP (`backend/desktop_main.py`) baru kalau biaya startup terasa |
| Data | Tabel baru `clip_projects` + `clips`; file di `MEDIA_DIR/Clipping/<tanggal> <slug> (<id>)/` | Clip tidak dipaksa masuk `video_projects` (banyak kode mengandaikan proyek Studio) |
| Galeri & Kalender | Sumber baru `"clipping"` di `listVideoGallery()` dan `listUploadable()` (preseden YouTube Editor) | Skema `upload_jobs`, uploader, insight hook, dan status terjadwal/terposting tidak berubah |
| Mesin di rilis | Paket diunduh sekali ke `DATA_DIR/autoclip/`, bukan dibundel di installer | Runtime Python + Whisper + model bisa > 1 GB. Unduhan lewat server download Traktiva + verifikasi hash (pola `electron/updater.js`) |
| Dasar branch | `rifq/clipping` dari `rifq/admin-plus`, bukan `dev` | Jadwal/galeri/upload berubah besar di admin-plus. **Belum dikonfirmasi owner**; aturan tim menyebut `dev` |

## Yang sudah dibangun (UI dulu, bisa dipakai end-to-end untuk clip manual)

### Menu & halaman

| Route | File | Isi |
|---|---|---|
| `/clipping` | `app/(dashboard)/clipping/page.tsx`, `clip-project-list.tsx`, `engine-note.tsx`, `types.ts` | Daftar proyek (thumbnail, durasi, jumlah clip), menu kartu (Buka folder, Hapus), banner status mesin |
| `/clipping/baru` | `baru/page.tsx`, `baru/new-clip-form.tsx` | Form sumber: file lokal (tombol "Pilih video…" di Electron, kolom path di web) atau link YouTube; platform, panjang clip, jumlah, gaya caption, bahasa |
| `/clipping/[id]` | `[id]/page.tsx`, `[id]/workspace.tsx`, `[id]/clip-editor.tsx` | Ruang kerja 3 langkah: pemutar (Awal/Akhir di sini, Putar cuplikan, Tambah clip), daftar kandidat (pilih render, Ubah, Hapus), bagian Hasil |

Menu: `lib/nav.ts` slug `clipping` (grup "Buat Konten"). Baris di `docs/architecture.md` sudah ditambah.

### Data (`lib/db/schema.ts`, migrasi `drizzle/0020_salty_morph.sql`)

- `clip_projects`: `id`, `title`, `source` (file MEDIA_DIR-relatif atau URL https), `folder` (MEDIA_DIR-relatif),
  `duration` (detik, null sampai diketahui), `options` (JSON `ClipOptions`), `status` (`draft|running|done|failed`),
  `error`, `created_at`, `updated_at`.
- `clips`: `id`, `project_id`, `start`, `end` (detik di sumber), `title`, `hook`, `cover_title`, `caption`,
  `tags` (JSON `string[]`), `origin` (`manual|ai`), `score` (0–10, null), `selected` (bool), `status`
  (`planned|done|failed`), `video`, `cover` (render, MEDIA_DIR-relatif), `error`. Index `clips_project_idx`.
- `ClipOptions` (di `lib/clipping/shared.ts`): `platforms` (`tiktok|instagram_reels|youtube_shorts[]`),
  `template` (`classic|editorial|street|news|cinema`), `maxClips` (1–20), `minSec`, `maxSec`, `language` (`auto|id`).

Folder proyek berisi `source.<ext>`: hard-link bila drive sama (fallback copy), jadi file asli tidak tersentuh.

### Server

- `lib/clipping/shared.ts`: konstanta pilihan + helper murni (`clock`, `parseClock`, `lengthLabel`, `canPreview`,
  `SOURCE_EXTENSIONS`). Dipakai server dan browser, tanpa import.
- `lib/clipping/engine.ts`: `clipEngine()` → `missing | ready | broken`. Mencari env `AUTOCLIP_CLI`, lalu
  `autoclip` di PATH, lalu `--version` (timeout 20 dtk), cache 60 detik di globalThis.
- `lib/clipping/projects.ts`: semua akses DB + file. `getClipProject`, `listClipProjects` (dengan hitungan clip),
  `listClips`, `getClip`, `createClipProject`, `assertClipRange` (≥1 detik, tidak melebihi durasi +0,5 dtk),
  `insertClip`, `updateClip`, `deleteClip`, `deleteClipProject`, `openClipFolder`.
- Server actions `app/(dashboard)/clipping/actions.ts` (validasi zod, pesan error Indonesia untuk toast):
  `createClip`, `deleteClipProject`, `openFolder`, `addClip`, `updateClip`, `setClipSelected`, `deleteClip`.
- `lib/media.ts`: `openMediaFolder(rel)` baru.

### Desktop (Electron)

- `electron/main.js`: `ipcMain.handle("dialog:open-video")` di `setupWindowControls` (hanya halaman sendiri).
- `electron/preload.js` + `types/desktop.d.ts`: `window.desktop.pickVideoFile(): Promise<string | null>`.
  Mode web tetap jalan: form memakai `useSyncExternalStore` untuk mendeteksi bridge dan menampilkan kolom path.

### Skrip dev

`scripts/try-clipping.mts`: uji lapisan lib tanpa UI (path relatif, file hilang, format salah, clip <1 detik, akhir
melebihi durasi, ubah, hapus proyek + folder, file asli tetap ada). Membersihkan dirinya sendiri.

## Cara menjalankan dan memeriksa

```bash
npm run dev                                                   # http://localhost:3000/clipping
node_modules\electron\dist\electron.exe D:\BOT\traktiva-v2   # butuh next dev jalan; restart setelah ubah main.js/preload.js
npx next typegen && npx tsc --noEmit                          # typegen wajib setelah menambah/mengubah route
npm run lint
npx tsx --conditions=react-server scripts/try-clipping.mts [video.mp4]
```

Status saat dokumen ini ditulis: `tsc` 0 error, `lint` 0 error (33 warning lama di file lain), skrip try lulus,
alur manual dites di browser dan Electron. Data uji sudah dihapus (tidak ada proyek clipping di DB dev).

Mesin clipping belum terpasang di PC ini: halaman menampilkan banner "Mesin clipping belum terpasang". Di dev,
arahkan `AUTOCLIP_CLI` ke program `autoclip` lalu restart server.

## AutoClip: fakta yang sudah dicek (sumber v1.6.4)

- Repo https://github.com/zhouxiaoka/autoclip, MIT, v1.6.4 (29 Nov 2026). Python ≥ 3.11 (bundle desktop 3.13), FFmpeg.
  Rilis: `AutoClip.Desktop_1.6.4_x64-setup.exe` 204 MB, `autoclip_mcp-1.6.4-py3-none-any.whl` 26 MB.
- CLI: `autoclip produce | outputs | ingest | render | run | list | show | mcp`. MCP: `start_quick_output`,
  `get_quick_output_status`, `prepare_media`, `render_from_plan`, `list_styles`, `check_environment`, dll.
  HTTP API di `/api/v1/*` (mode desktop: `backend/desktop_main.py`, port acak, tanpa Celery/Redis).
- Jalur yang dipakai (tanpa LLM):
  - `autoclip ingest <source> [--srt] [--browser] [--no-transcribe] [--keyframes]` = `prepare_media()`:
    unduh (yt-dlp) + transkrip lokal → `project_id` + `srt_path` (`<project>/raw/input.srt`).
  - `autoclip render <project_id> --plan plan.json [--platform] [--template] [--no-subtitles] [--brand-outro] [--no-kits]`
    = `render_from_plan()`: potong, 9:16, caption, cover, ZIP publish kit.
- Sumber yang diterima `prepare_media`: URL https `youtube.com | youtu.be | bilibili.com | b23.tv`, atau file lokal
  `.mp4 .mov .mkv .webm .avi`.
- Transkripsi: SenseVoice dipakai lebih dulu kalau runtime-nya siap, kalau tidak Whisper lokal
  (`generate_subtitle_for_video(method="auto")`). SenseVoice tidak mendukung Indonesia → jangan pasang runtime-nya.
  Bagaimana bahasa Whisper dipaksa ke `id` **belum dicek**.
- Skema plan (`ExternalRenderPlan`, pydantic `extra="forbid"`), 1–20 clip:

  ```json
  {
    "clips": [
      { "id": "^[a-zA-Z0-9_-]{1,64}$", "title": "1-200", "start": 0, "end": 0,
        "scenes": [{ "start": 0, "end": 0, "label": "≤120" }],
        "hook": "≤120", "cover_title": "≤120", "caption": "≤2000", "tags": ["maks 20"] }
    ],
    "platforms": ["tiktok"], "template": "classic", "subtitles": true, "brand_outro": false
  }
  ```

  Tiap clip wajib `start/end` atau `scenes` (maks 30, untuk jump cut). `id`, `scenes`, `template` opsional.
  Batas panjang teks ini sudah dicerminkan di zod `ClipPatch` pada `actions.ts`.
- Platform id: `douyin`, `xiaohongshu`, `bilibili`, `tiktok`, `instagram_reels`, `youtube_shorts`, `youtube_long`.
  Gaya bawaan: `classic`, `editorial`, `street`, `news`, `cinema`.
- Data dir: `AUTOCLIP_APP_DIR` / `AUTOCLIP_DATA_DIR` (SQLite `autoclip.db`).
- Telemetri/promo: Sentry no-op tanpa DSN; PostHog lewat env `AUTOCLIP_POSTHOG_KEY`; promo sponsor dari
  `backend/presets/sponsor_promo_config.json` → **pastikan nonaktif** saat dibundel (isinya belum dicek).
- Benchmark README (klaim mereka, Apple Silicon): 1j43m dengan subtitle → 7,5 mnt / 10 clip; 2j52m Whisper lokal → 29,5 mnt.
- Referensi di repo AutoClip: `skills/autoclip/SKILL.md`, `docs/CLI_AND_MCP.md`, `docs/MCP.en.md`,
  `backend/services/zero_key_pipeline.py`, `backend/mcp_server.py`.

Lingkungan PC ini: `py --list` → Python 3.14.6; tidak ada `uv`, `pipx`, Docker. Memasang AutoClip (uv + Python 3.12
atau installer desktop) butuh persetujuan owner.

## Langkah berikutnya (urutan)

1. **Spike AutoClip, tanpa mengubah Traktiva.** Pasang, lalu `ingest` → plan manual → `render` pada satu video
   Indonesia 20–30 menit. Catat: durasi tiap tahap, ukuran runtime + model, cara memaksa bahasa Whisper, output JSON
   pasti dari `ingest`/`render` (path file hasil), status telemetry/promo.
2. **`lib/clipping/ingest.ts`.** Panggil CLI `autoclip ingest`, salin SRT ke folder proyek, isi `duration`. Kolom
   transkrip dan `engineProjectId` belum ada → migrasi `0021`. Status `running` + progres dari stdout; pembatalan
   lewat `lib/jobs.ts` (`inJob`, `jobSignal` → kill proses). Tandai job terputus di `instrumentation-node.ts`.
3. **`lib/clipping/plan.ts`.** Parse SRT → jendela ±15–20 menit → `askWriter()` (`lib/writer.ts`) → JSON kandidat
   (`start`, `end`, `title`, `hook`, alasan, skor) → validasi zod + `assertClipRange` + `applyRules()` → simpan
   dengan `origin: "ai"` (`insertClip` perlu varian untuk origin/score/judul) → badge "AI" di kandidat.
   Transkrip panjang wajib di-jendelakan: mode Gemini/ChatGPT web kewalan satu prompt raksasa.
4. **`lib/clipping/render.ts`.** Clip `selected` → `ExternalRenderPlan` → `autoclip render` → salin hasil ke folder
   proyek → `clips.video/cover`, `status = done` → tampil di bagian Hasil. Tambah tombol "Render clip terpilih".
5. **Galeri + Kalender.** Sumber `"clipping"` di `lib/video-gallery.ts` `listVideoGallery()` dan
   `app/(dashboard)/jadwal/actions.ts` `listUploadable()` (preseden YouTube Editor: `projectId` 0 → null, caption dan
   `judul` dari clip).
6. **Status bar.** Item "Mesin clipping": `AppStatus` di `app/api/status/route.ts` + `components/status-bar.tsx`.
7. **Rilis.** Paket mesin diunduh sekali ke `DATA_DIR/autoclip/` + verifikasi hash, remote flag `clipping`
   (`remoteFlag` di `lib/server-info.ts`), update `CLAUDE.md`.

## Gotcha di kode ini

- SQLite dijalankan tanpa `PRAGMA foreign_keys` → hapus `clips` manual (sudah di `deleteClipProject`).
- `revalidatePath` tidak bisa dipanggil dari skrip → logika inti ada di `lib/clipping/projects.ts`, action hanya
  validasi + `touch()` (perbarui `updated_at` + revalidate).
- Pratinjau pemutar hanya MP4/WebM; `/api/media` memakai `mimeOf` (`lib/media.ts`) yang belum mengenal mov/mkv/avi.
- Tombol menu kartu baru terlihat saat hover (pola `project-list.tsx`).
- `rulesPrompt()` menyebut CTA sebagai "spoken at the end"; untuk clip, CTA masuk caption → prompt planner perlu versi sendiri.
- Belum ada: ganti nama proyek, drag-drop file, item status bar.

## Aturan tim yang berlaku (ringkas `CLAUDE.md`)

Baca `CLAUDE.md` + `docs/architecture.md` sebelum mengubah kode. Branch `rifq/<fitur>`, PR kecil (±30 file) ke `dev`,
`git pull --rebase origin dev` lalu `npx tsc --noEmit` + `npm run lint` bersih. Migrasi: ubah `lib/db/schema.ts`,
`npm run db:generate`, commit isi `drizzle/`; nomor bentrok → generate ulang. File rawan bentrok:
`video/[id]/wizard.tsx`, `video/project-actions.ts`, `lib/edit.ts`, `video/[id]/editor.tsx`. Commit message English,
teks UI Indonesia. Konfirmasi pakai `confirmDialog()`, preview pakai `openLightbox()`. Kerja berat di server.
`npm run dist` dari PowerShell.

## Pertanyaan terbuka untuk owner

1. Dasar branch: lanjut di atas `rifq/admin-plus`, atau rebase ke `dev`?
2. Sumber v1: file lokal + link YouTube saja (rekaman LIVE menyusul)?
3. Mesin di rilis: diunduh sekali saat fitur pertama dibuka, bukan dibundel?
4. Boleh memasang AutoClip (uv + Python 3.12) di PC ini untuk spike?
