# Clipping Video: rencana, progres, dan langkah lanjutan

> Diperbarui 1 Des 2026. Branch `rifq/clipping`. Baca `CLAUDE.md` dan `docs/architecture.md` dulu, lalu ini.

## Tujuan

User memberi video panjang (file lokal atau link YouTube), bagian terbaiknya dipilih (manual atau oleh AI), lalu
dipotong jadi clip 9:16 siap upload (caption Indonesia + cover), muncul di Galeri, dan bisa dijadwalkan lewat
Kalender Upload dengan uploader Traktiva sendiri.

Di luar v1: rekaman LIVE, Style Cloner AutoClip, template HTML/GSAP, publish lewat AutoClip, menyunting clip di Studio.

## Keputusan desain

| Keputusan | Pilihan | Alasan |
|---|---|---|
| Jalur AutoClip | Split tanpa-LLM: `ingest` (unduh + transkrip) → penulis AI Traktiva → `render` | Prompt AutoClip hanya menghasilkan Tionghoa/Inggris. Penulis AI Traktiva sudah ada (`lib/writer.ts`) |
| Cara memanggil | CLI `autoclip`, satu proses per langkah, pin v1.6.4, tanpa fork | Kontrak publik, tanpa server tambahan |
| Data | Tabel `clip_projects` + `clips`; file di `MEDIA_DIR/Clipping/<tanggal> <slug> (<id>)/` | Clip tidak dipaksa masuk `video_projects` |
| Galeri & Kalender | Sumber `"clipping"` di `listVideoGallery()`; `listUploadable()` memakai pseudo-project 0 (preseden YouTube Editor) | Skema `upload_jobs` dan uploader tidak berubah |
| Gaya render | Gambarnya dipotong mesin (lewat Python-nya sendiri: layout + fokus). Teksnya — kartu judul dan subtitle — digambar Traktiva sendiri dengan mesin caption editor Studio (`lib/edit.ts`): 8 tampilan judul, 8 tampilan subtitle, sorot kata yang diucapkan, animasi masuk | Pratinjau langsung di halaman sama persis dengan hasil render (satu kode gambar), seperti di editor Studio. Perintah `render` mesin hanya meneruskan tiga pengaturan dan subtitlenya kecil; memanggil modul internal mesin = kontrak yang kurang publik (mesin di-pin 1.6.4) |
| Model Whisper | `small`, lewat `ai-model-settings.json` di folder data AutoClip | Jauh lebih tepat untuk Indonesia dari `base` (bandingan di bawah) |
| Platform | Satu per proyek (seluruhnya 9:16) | Satu clip = satu video |
| Transkrip link YouTube | Caption milik YouTube lewat `youtube-transcript-api` 1.2.5 (MIT), lalu `ingest --srt --no-transcribe` (unduh saja); tanpa caption → Whisper di perangkat | Terima caption 1 dtk, unduh ±30 dtk: video 17,5 mnt jadi ±33 dtk vs ±8,5 mnt. File lokal tetap Whisper |
| Cek antibot YouTube | Berhenti + satu kalimat jujur (tunggu, atau pakai file) | Aturan `CLAUDE.md`; cookie/login tidak dipakai untuk melewatinya |
| Progres tidak hilang saat pindah halaman | Pekerjaan jalan di server; teks progres + waktu berjalan disimpan di baris proyek dan dibaca kartu, ruang kerja, status bar; selesai → toast dari halaman mana pun | Permintaan owner |
| Model AI pemilih clip | Pemilih di langkah "Pilih clip": API dari Pengaturan (model langsung dari `GET /models` penyedia, terbaru dulu), ChatGPT, Gemini, agen di PC. Pilihan disimpan per proyek (`options.writer`); model yang dipilih tidak diam-diam diganti AI lain | Permintaan owner ("pemilihan model dari yang tersambung, fetch model terbaru") |
| User tidak melihat mesin | Tidak ada banner/setelan mesin di UI | Keputusan owner: user tidak boleh dibingungkan config |
| Editor clip (7 Des 2026) | Halaman `/clipping/[id]/clip/[clipId]` ala CapCut menggantikan dialog "Gaya video" dan "Ubah": monitor 9:16 (seret/gulir untuk geser & zoom video, seret/tarik judul & subtitle), panel properti (Video · Judul · Subtitle · Info), timeline (trim dengan snap ke transkrip, geser clip, lama judul, blok subtitle), daftar clip. Gaya per clip di `clips.style` (null = gaya proyek); "Terapkan ke semua clip" menjadikannya gaya proyek | Permintaan owner: "ukuran video bisa digeser-geser, subtitle juga", per clip + terapkan ke semua |
| Teks & merek (7 Des 2026) | Panel teks penuh di editor (font per suasana, gaya kotak, warna, animasi masuk/keluar, outline, bayangan, jarak), 28 template untuk judul & subtitle, bawaan tanpa animasi (animasi dipilih terpisah dan tetap saat ganti template). Keluar = animasi masuk diputar terbalik (`mirroredOut` di `lib/edit.ts`, sama di `captionStill`). Tab "Merek": watermark (`style.mark`, teks sepanjang clip, bisa diseret) dan bilah progres (`style.bar`). Subtitle salah dengar diperbaiki langsung (`fixCue` → baris SRT proyek) | Permintaan owner: font & gaya lebih kaya, animasi lebih baik, bawaan tanpa animasi |
| Koreksi subtitle AI (7 Des 2026) | `lib/clipping/fix.ts`: rapikan waktu (tanpa tumpang tindih, baris berulang digabung, min 0,4 dtk), lalu AI proyek mengoreksi per 80 baris dengan konteks judul, deskripsi YouTube (`options.about`) dan daftar nama (`options.glossary`). Hanya baris yang berubah dikembalikan; kata baru wajib mirip ejaannya dengan kata yang diganti, angka, atau ada di daftar nama (`plausible`), jadi AI tidak bisa mengganti nama orang/tempat lain. Jalan otomatis di akhir tahap Transkrip (gagal = transkrip tetap apa adanya) dan manual lewat tahap `koreksi` | Owner: subtitle sering salah nama/istilah. Uji 332 baris: 21 dtk; versi tanpa penjaga sempat mengganti "Igor Toli" jadi "Bojan Hodak" |
| Preset gaya (7 Des 2026) | `settings.clipPresets` (berlaku untuk semua proyek di PC ini): seluruh gaya clip kecuali posisi gambar. Menu "Preset" di editor (pakai / simpan / hapus) dan pilihan "Preset gaya" di form proyek baru | Owner: simpan settingan subtitle dan lainnya |
| A-roll/B-roll, J/L-cut (7 Des 2026) | `clips.edit` (migrasi 0025), terpisah dari gaya supaya preset & "terapkan ke semua" tidak menyalin isi clip. A-roll = rentang clip sendiri + bagian lain video yang sama (`edit.parts`, tiap bagian punya sambungan cut/J/L + detik). `clipTimeline()` di `shared.ts` = satu sumber kebenaran: letak gambar dan suara tiap bagian (J/L hanya menggeser titik ganti suara; sumber tetap kontinu). Subtitle mengikuti suara. B-roll (`edit.broll`) = momen lain video ini atau file video/gambar (disalin ke `<folder>/broll/`), menutup gambar, suara A-roll jalan terus. Render: tiap bagian input sendiri dengan `-ss` + `concat` untuk gambar dan suara; B-roll video digeser dengan `setpts` (bukan `-itsoffset`, yang tidak menggeser input ber-`-ss`). Pratinjau: elemen video gambar (bisu) + elemen suara dengan jam sendiri + elemen per B-roll. Tab "Susun" + timeline waktu clip | Permintaan owner. Uji render: 2 bagian + J-cut 0,6 dtk + B-roll, 16 dtk, frame cocok dengan sumber |
| AI B-roll (7 Des 2026) | `lib/clipping/broll-ai.ts`, tahap `broll` (`startAutoBroll`): AI proyek baca subtitle clip, pilih ≤4 momen (bukan 2 dtk pertama, tidak tumpang tindih), tiap momen diisi dari sumber yang dicentang secara berurutan: video ini (`video_at` dari transkrip di luar clip) → berita YouTube (yt-dlp `ytsearch8:` lalu `--download-sections` beberapa detik saja, ±1/3 durasi video) → stok Pexels (kunci di `settings.pexelsKey`) → Flow Omni teks-ke-video. B-roll AI ditandai `auto` + `credit`; dijalankan ulang mengganti B-roll AI saja. Cek bot YouTube = sumber berita berhenti, tidak diakali. Editor mengikuti `clips.edit` dari server bila tidak ada perubahan belum tersimpan | Owner memilih semua sumber (berita: risiko hak cipta disadari owner). Uji: clip Persib → 2 cuplikan berita highlight + 1 momen video sendiri, tanpa cek bot |
| Render gambar (7 Des 2026) | ffmpeg milik app, satu proses per clip: potong sumber, letakkan gambar (`pictureBox` di `lib/clipping/shared.ts`, geometri yang sama dengan pratinjau), latar blur, volume, teks, lalu cover dari hasilnya. Mesin AutoClip tinggal untuk transkrip | Zoom/geser bebas tidak bisa lewat `render_draft` mesin; satu geometri = pratinjau sama dengan hasil |

## Yang sudah dibangun

### Halaman

| Route | Isi |
|---|---|
| `/clipping` | Daftar proyek: thumbnail (frame video `<folder>/thumb-1.jpg`, atau thumbnail YouTube selama link belum diunduh), durasi, jumlah clip, "belum ditranskrip". Kartu proyek yang berjalan diberi lapisan gelap: tahap + teks progres + waktu berjalan; daftar menyegarkan diri tiap 3 dtk selama ada yang `running` |
| `/clipping/baru` | Form lebar penuh: Link YouTube (preview otomatis: thumbnail, judul, channel, durasi, jumlah ditonton, tanggal, deskripsi, perkiraan jumlah clip) atau file lokal (tombol "Pilih video…" di Electron); platform, panjang clip, jumlah, bahasa caption, nama proyek |
| `/clipping/[id]` | Satu layar tanpa gulir halaman (dari xl; di bawah itu panel menumpuk dan halaman menggulir). Atas: judul; bilah langkah ringkas (Transkrip → Pilih clip → Render, tiap ubin menunjukkan status; saat berjalan: teks progres + waktu + tombol "Batalkan"), di kanannya pemilih model AI, tombol "Gaya video", dan tombol langkah berikutnya. Kiri: pemutar (poster = thumbnail) + garis waktu (klik/geser, pegangan awal/akhir) + alat satu baris (pintasan Spasi, ←/→, I, O, Enter) + transkrip yang menggulir sendiri (klik baris untuk mendengar, cari). Kanan: tab Kandidat clip / Hasil render. Dialog "Gaya video" (seperti editor YouTube: kiri tiga tab — Gambar / Kartu judul / Subtitle — dengan titik "dipakai"; kanan monitor kotak-kotak dengan ganti clip ← →, penggeser waktu, Spasi. Teks yang tampil diberi garis putus-putus: seret untuk memindah, titik merah muda untuk ukuran. Tanpa tombol Simpan: tiap perubahan tersimpan sendiri 600 ms kemudian; Ctrl+Z / Ctrl+Shift+Z urungkan/ulangi, satu seretan = satu langkah; tombol kembalikan ke bawaan) |

Tinggi halaman ruang kerja berasal dari jendela (`calc(100svh − …)`): kolom tempat halaman duduk ikut membesar
bersama isinya, jadi `flex-1` saja tidak pernah membatasi tinggi. Kiri dibagi rasio tetap: pemutar 3 bagian,
transkrip 2 bagian. Di jendela pendek (768 px) semuanya masih muat tetapi pemutar kecil (±258×145).

Komponen ruang kerja: `[id]/pipeline.tsx` (bilah langkah), `source-player.tsx`, `transcript.tsx`, `clip-list.tsx`,
`results.tsx`, `clip-editor.tsx`, `[id]/writer-picker.tsx` (pemilih model + muat ulang daftar model),
`[id]/style-dialog.tsx` (gaya video), `[id]/clip-stage.tsx` (panggung pratinjau langsung),
`[id]/text-render.ts` (menggambar teks clip jadi PNG untuk render; hanya di browser); `baru/link-preview.tsx`; `parts.tsx` (`Thumb` dengan fallback `hqdefault`,
`useNow`, `elapsed`).
Halaman ruang kerja dan daftar menyegarkan diri tiap 3 detik selama proyek `running`.

### Data (`lib/db/schema.ts`, migrasi `0020`–`0023`)

- `clip_projects`: `title`, `source` (file MEDIA_DIR-relatif atau URL https), `folder`, `duration`, `options`
  (`ClipOptions`), `status` (`draft|running|done|failed`), `stage` (`transkrip|pilih|render`, null saat idle),
  `progress` (satu baris teks tahap yang berjalan), `stageDone` (tahap terakhir yang selesai sendiri; batal
  mengosongkannya — dasar toast "Selesai" di status bar), `error`, `engineId` (id proyek di sisi AutoClip),
  `transcript` (SRT), `created_at`, `updated_at` (waktu mulai tahap selama `running`).
- `clips`: `project_id`, `start`, `end`, `title`, `hook` (kartu judul di awal video), `coverTitle`, `caption`,
  `tags`, `origin` (`manual|ai`), `score`, `selected`, `status` (`planned|done|failed`), `video`, `cover`, `error`.
- Clip yang diubah setelah dirender kembali `planned` (menunggu render ulang).

### Server

- `lib/clipping/engine.ts`: menemukan mesin (`AUTOCLIP_CLI` [hook dev] → `DATA_DIR/autoclip/runtime` → PATH),
  `runClipCli` (perintah `autoclip`), `runClipPython` (skrip di Python-nya mesin; dipakai render), keduanya: stdout
  JSON, ekor stderr untuk log, pembatalan = bunuh pohon proses; `setClipProgress` (baris unduh paling sering tiap
  1,5 dtk), `engineResult`, `engineFile`,
  `beginStage`, `runClipJob`, `failInterruptedClips` (dipanggil dari `instrumentation-node.ts`).
  Detail error mesin (bisa Tionghoa) hanya ke log; user menerima satu kalimat biasa.
- `lib/clipping/ingest.ts`: `transcribeProject`. Link YouTube: caption diambil lewat Python-nya mesin
  (`-m youtube_transcript_api`, skrip inline; prioritas `id`, `en`, lalu bahasa apa pun; buatan creator sebelum
  otomatis) → `captionsToSrt` (baris YouTube saling tumpang tindih, jadi tiap baris berakhir di awal baris
  berikutnya) → `<folder>/transkrip.srt` → `autoclip ingest --srt … --no-transcribe`. Tanpa caption (tidak ada,
  `RequestBlocked`, paket belum terpasang): Whisper seperti file lokal. SRT ke `transcript`; video hasil unduh
  di-hard-link ke `<folder>/source.mp4` dan menjadi `source`.
- `lib/clipping/srt.ts`: `parseSrt` (tanpa import; dipakai halaman dan planner).
- `lib/clipping/plan.ts`: `planProject` → transkrip dipecah per ±15 menit → satu prompt per jendela (progres
  "AI membaca bagian i dari n…") → validasi (zod, panjang min/max, tidak menimpa clip yang sudah ada >50%) →
  `origin: "ai"` + skor. Caption melalui `applyRules()`. AI yang dipakai: `options.writer` proyek (bawaan =
  "default" = ikut Pengaturan → Penulis AI).
- `lib/writer.ts`: `WRITER_PICK` (`default | api:<model> | chatgpt | gemini | cli:<id>`), `writerChoices()` (yang
  tersambung + daftar model), `assertWriter()`, `askWriterAs()` (satu penulis bernama, tanpa fallback).
  `lib/writer-agents.ts`: `listApiModels()` (`GET /models`, diingat 10 menit, model terbaru dulu).
- `lib/clipping/render.ts`: `renderProject` → clip `selected` yang belum `done` → skrip Python (string di berkas
  ini) memotong gambarnya saja (`Draft` dengan layout + fokus, tanpa subtitle dan tanpa hook; progres "Memotong clip n
  dari m…") → teks clip (`lib/clipping/burn.ts`, tiga clip bersamaan; progres "Menulis teks clip n dari m…") →
  `<folder>/clip-<id>.mp4` + `.jpg` (cover tetap dari mesin). Hasil yang bukan 9:16 dianggap gagal.
- `lib/clipping/text.ts` (murni; dipakai halaman, browser, server): `ClipStyle` = layout + fokus + resolusi +
  `title` {on, look, sec, style} + `subtitle` {on, look, words, style}, di mana `style` adalah `CaptionStyle` milik
  editor Studio (`lib/edit.ts`). `TITLE_LOOKS`/`SUBTITLE_LOOKS` = 8 tampilan jadi dari `CAPTION_LOOKS`;
  `clipCaptions` (transkrip clip dalam potongan ≤ N kata), `clipLayers` (semua yang digambar di atas clip; dengan
  sorot kata: satu gambar per kata), `drawPicture` (potongan 9:16 seperti mesin), `clipStyleOf` (mengisi bawaan;
  gaya lama berbentuk berbeda → bawaan).
- `lib/clipping/burn.ts`: `saveClipText` (teks yang digambar halaman → `<folder>/teks/<id clip>/n.png` +
  `manifest.json`; semua harus PNG sah atau tidak ada yang ditulis), `readClipText`, `burnClipText` (ffmpeg; gambar
  teks digambar pada resolusi akhir, videonya diskalakan lebih dulu; filter dibaca dari `filter.txt` dan ffmpeg
  jalan di folder itu supaya perintahnya pendek). Kurva animasinya = `captionStill()` di `lib/editor.ts`, fungsi
  yang juga dipakai ekspor editor Studio.
- Alur "Render" dari halaman: `renderAll` di `workspace.tsx` menggambar teks tiap clip terpilih
  (`drawClipOverlays`, `text-render.ts`; label tombol "Menggambar teks i dari n…") → `saveClipText` → baru
  `startStage("render")`; aksi itu menolak kalau ada clip terpilih yang teksnya belum ada. Setelah itu pekerjaan
  jalan sendiri di server. Gaya: tersimpan di `options.style`; `setClipStyle` membuat clip yang sudah jadi kembali
  `planned`. Gambar bantu untuk cara memotong: `public/clip-styles/layout-*.jpg`, `focus-*.jpg`.
- `lib/clipping/projects.ts`: akses DB + file; `clipThumb`/`clipThumbs`/`makeClipThumb` (frame 20% lewat
  `extractFrames`, dibuat saat proyek file dibuat dan setelah unduh); `renderedClips()` untuk Galeri & Kalender.
- Server actions `app/(dashboard)/clipping/actions.ts`: `createClip`, `deleteClipProject`, `openFolder`,
  `linkPreview`, `linkDetails`, `addClip`, `updateClip`, `setClipSelected`, `deleteClip`, `writerChoices`,
  `setClipWriter`, `setClipStyle`, `saveClipText`, `startStage` (menolak model yang tidak tersambung sebelum
  tahap "pilih", dan teks clip yang belum digambar sebelum "render"), `cancelStage`.
- Status bar (`app/api/status/route.ts`, `components/status-bar.tsx`): proyek clipping yang berjalan = tugas
  `c<id>` (jenis `clip`, tanpa adegan, "Clipping · <progres>", tombol Batalkan → `cancelStage`); tahap yang
  selesai/gagal → toast "Selesai:/Perlu dicek:" dengan link. Halaman mengirim event `traktiva:status` setelah
  memulai/membatalkan supaya status bar membaca ulang segera.
- Galeri (`lib/video-gallery.ts`, `galeri-video/video-grid.tsx`): sumber `"clipping"`, label "Clipping", tombol
  Jadwalkan + Buka proyek; hapus hanya dari halaman Clipping.
- Kalender (`app/(dashboard)/jadwal/actions.ts`): clip yang sudah dirender masuk `listUploadable()`.

### Skrip dev

`scripts/try-clipping.mts` — tanpa argumen: cek lapisan lib (validasi, clip, hapus). `--engine <sumber>`: mesin
sungguhan (transkrip lalu render satu clip), mencetak teks progres selama tahap berjalan dan thumbnail sebelum/
sesudah. Membersihkan dirinya sendiri. `D:\BOT\autoclip-spike\work\uji-75detik.mp4` = video uji lokal pendek.

## Cara menjalankan

```bash
npm run dev:electron                                   # atau npm run dev
npx tsc --noEmit && npm run lint
npx tsx --conditions=react-server scripts/try-clipping.mts [--engine <video.mp4 | link YouTube>]
```

Mesin di PC dev ini: venv di `D:\BOT\autoclip-spike\venv` (Python 3.12, AutoClip 1.6.4 + faster-whisper 1.2.1 +
youtube-transcript-api 1.2.5), ditautkan lewat junction `data/autoclip/runtime` → venv itu. **Jangan hapus
folder spike selama junction dipakai.** Rilis harus memasukkan `youtube-transcript-api` ke runtime itu.

Mesin video Flow di PC dev ini sejak 1 Des 2026: source upstream `D:\BOT\flow2api` (HEAD 43faf71 + patch
Traktiva, venv Python 3.11) dibangun dengan `pwsh -File sidecar/flow2api/build.ps1 -Src D:\BOT\flow2api` →
`dist-sidecar/flow2api` (153 MB), yang app pakai otomatis (mode sidecar, `127.0.0.1:38127`). Setelah build
ulang, restart server dev. Di PC dev ini akun Google sudah tersambung (1 Des 2026) dan penulis API = Z.AI
(`glm-5.3-flash`), jadi "Pilih dengan AI" bisa diuji di sini.

## Hasil spike (diukur 1 Des 2026, i9-14900HX, RTX 4070 Laptop, Whisper CPU int8)

| Uji | Hasil |
|---|---|
| Pemasangan | venv Python 3.12 + `requirements.txt` + wheel + paket Whisper = 587 MB (belum termasuk model) |
| Model Whisper `small` | ± 500 MB di `<data>/whisper-models`; satu-satunya host yang dihubungi: huggingface.co |
| Video uji 25 mnt, model `base` | `ingest` 124 dtk (termasuk unduh model pertama) |
| Link YouTube 17,5 mnt (1080p, 394 MB), `base` | `ingest` 153 dtk (unduh + transkrip), 392 cue, tanpa login |
| Link yang sama, `small` | `ingest` ± 505 dtk, 368 cue |
| Link yang sama, caption YouTube → unduh saja | **33 dtk** total, 464 cue (`id` otomatis), lewat UI oleh owner |
| File lokal 75 dtk, `small` | transkrip 38 dtk (progres: "Menyiapkan video…" 20 dtk → "Mengenali ucapan…"), render 5 dtk |
| Banyak permintaan beruntun ke YouTube | setelah ±15 menit tes (puluhan permintaan, 3 unduhan 394 MB) YouTube meminta "Sign in to confirm you're not a bot": caption `RequestBlocked`, unduhan yt-dlp gagal. Belum diketahui berapa lama |
| Render `classic` | clip 30 dtk → 1080×1920 + cover dalam 6–8 dtk |
| Render gaya `editorial` | turun diam-diam ke `classic` (`missing_runtime`) |
| Telemetri/promo di jalur CLI | tidak ada (PostHog butuh `AUTOCLIP_POSTHOG_KEY`, promo hanya di endpoint HTTP pengaturan) |
| Pin `av==18.1.0` milik AutoClip | versi yanked di PyPI (alasan memory corruption) |

Kualitas transkrip pada video yang sama: `base` "focer Amazon senilai 8.5 USD" / "hypenya", `small` jauh lebih
benar. Karena itu `small` dipilih walau ± 3× lebih lambat. AutoClip membatasi Whisper ke 2 thread CPU.

## Status pengujian (1 Des 2026)

- ✅ `tsc` 0 error, `lint` 0 error (33 warning lama), `try-clipping.mts` lulus.
- ✅ Di browser (Chrome headless, server dev): buat proyek dari file → Buat transkrip → potong 2 clip dengan
  keyboard → Render → hasil tampil, dan muncul di Galeri. Halaman `/clipping`, `/clipping/baru`, `/galeri-video`,
  `/jadwal` merespons 200.
- ✅ `try-clipping.mts --engine <file lokal>`: thumbnail saat dibuat, progres, transkrip, thumbnail lokal, render,
  proyek `done`.
- ✅ Link YouTube lewat UI (proyek owner): caption → unduh → `transkrip.srt` (464 cue) + `thumbnail`, 33 dtk.
- ✅ Progres di browser (Chrome headless): ruang kerja "Menyiapkan video… · 0:08", kartu daftar "Membuat transkrip ·
  … · 0:14", status bar "1 clipping 0:15" + panel dengan Batalkan; pindah ke halaman lain lalu toast
  "Selesai: <proyek>" saat tahap usai; tanpa error halaman.
- ❌ Teks kecepatan unduh ("Mengunduh video · 8,1 MiB/s") hanya diuji dengan memutar ulang log stderr lama;
   unduhan sungguhan belum bisa diulang karena cek antibot YouTube.
- ❌ Jalur gagal karena cek antibot: pesan barunya belum terlihat di UI (dilihat lewat skrip saja).
- ✅ "Pilih dengan AI" dengan model bernama (proyek uji, transkrip 464 baris): `glm-5.3-flash` → 8 clip dalam
  218 dtk, judul/hook/tag Indonesia, panjang 38–60 dtk, skor 8–9. Model yang tidak ada → gagal 0,4 dtk dengan
  pesan "Model … tidak bisa dipakai (API 400 …)", tanpa fallback ke AI lain.
- ✅ Pemilih model di browser: kelompok Bawaan / Z.AI (13 model, `glm-5.4` paling atas) / ChatGPT / Gemini / Di PC
  ini; pilihan tersimpan di proyek dan bertahan setelah reload; tombol muat ulang daftar model berfungsi.
- ✅ Editor gaya di browser (Chrome headless), mengikuti cara kerja editor YouTube: monitor 253×450, geser waktu ke
  20 dtk → pembacaan 0:20 dan jeda; seret subtitle 40 px kanan + 60 px bawah → posisi 0,5/0,72 → 0,658/0,853,
  tersimpan sendiri; titik merah muda 30 px → ukuran 6,2% → 7,3%; satu seretan = satu langkah urungkan (Ctrl+Z dua
  kali kembali ke awal, Ctrl+Shift+Z mengulang); ← → ganti clip; Spasi putar/jeda; Escape menutup dengan gaya
  tersimpan; bilah langkah menunjukkan gayanya.
- ✅ **Alur lengkap dari halaman**: Render → "Menggambar teks n dari 3…" → pekerjaan → 3 clip 720×1280 + cover
  dalam 30 dtk (105 dtk video; ±0,29 dtk per dtk). Bingkai hasil = monitor: latar blur, kartu judul dengan sorot
  kata, subtitle kotak kuning ("Harga / promo", 9%).
- ✅ Pekerjaan render lewat skrip (proyek uji, teks dari gambar yang tersimpan, 1080): 4 clip (43+52+38+58 dtk)
  jadi dalam 107 dtk (±0,56 dtk per dtk video; pembakaran teks tiga clip bersamaan).
- ✅ `captionStill()` yang dikeluarkan dari `lib/editor.ts` identik dengan kode aslinya di 96 kasus (8 animasi ×
  pemudaran akhir × 3 still × 2 tinggi), dibandingkan dengan `git show HEAD`.
- ✅ Aksi `saveClipText`: 93 gambar asli diterima dalam 242 ms; PNG palsu, JPEG, dan string kosong ditolak tanpa
  merusak teks yang sudah tersimpan.
- ❌ Handle seret teks belum dicoba dengan sentuhan (hanya mouse); tampilan di jendela pendek belum dilihat.
- ✅ Ruang kerja pas satu layar (Chrome headless): 0 px gulir halaman di 1440×900, 1920×1080, 1366×768; transkrip
  menggulir di dalam panel (179 / 251 / 126 px). Di 1100×800 panel menumpuk dan halaman menggulir (memang begitu).
- ❌ Memilih dengan ChatGPT, Gemini, atau agen CLI (Claude Code) belum dijalankan; kualitas antarmodel belum dibandingkan.
- ❌ Jadwal: clip sudah muncul di `listUploadable()`, tetapi membuat job upload dari clip belum dicoba.
- ❌ Mode Electron (tombol "Pilih video…") tidak diuji ulang setelah perubahan ini.
- ❌ Tombol Batalkan (ruang kerja maupun status bar) belum ditekan dalam uji.

## Langkah berikutnya

1. Percepat "Pilih dengan AI": 218 dtk untuk video 17,5 mnt dengan `glm-5.3-flash` (2 jendela). Kemungkinan karena
   mode berpikir GLM aktif (`askApi` tidak mematikannya) — coba `thinking` mati untuk pemilihan clip, atau model lain.
2. Uji menjadwalkan clip dari Kalender (dry-run).
3. Percepat transkrip file lokal: GPU NVIDIA (`AUTOCLIP_WHISPER_DEVICE=cuda`, butuh cuBLAS/cuDNN) atau model lain.
4. Rilis: app mengunduh paket mesin sendiri ke `DATA_DIR/autoclip/runtime` (venv siap pakai + model +
   `youtube-transcript-api`) dengan verifikasi hash — pola `electron/updater.js`; remote flag `clipping`; catat
   di `CLAUDE.md`.
5. Pantau seberapa cepat YouTube memunculkan cek antibot pada pemakaian normal (satu proyek = ±5 permintaan).
6. Gaya video di layar pendek (768 px): pemutar hanya ±258×145. Kalau terasa terlalu kecil, naikkan `xl:min-h-[40rem]`
   di `workspace.tsx` supaya halaman menggulir sedikit di layar seperti itu, atau rapatkan bilah alat.
7. Percepat pembakaran teks: ±0,56 dtk per dtk video (rantai `overlay` beruntun, satu per gambar teks; dengan
   sorot kata ada satu gambar per kata). Ide: semua gambar teks digabung jadi satu aliran (concat) lalu satu
   `overlay` — jangan pakai `loop` pada satu frame (lihat Gotcha).
8. Belum ada: ganti nama proyek, drag-drop file, pratinjau AVI, hapus/undo massal, pengaturan gaya di `/clipping/baru`,
   pengaturan lanjutan gaya (font, warna, ukuran, posisi per teks seperti di editor Studio).

## Gotcha

- SQLite tanpa `PRAGMA foreign_keys` → `deleteClipProject` menghapus `clips` manual.
- `revalidatePath` tidak bisa dari skrip → logika di `lib/clipping/`, action hanya validasi + refresh.
- Lint React Compiler: `ref.current` hanya boleh dibaca/diubah di handler event atau effect, bukan di helper
  yang dipanggil dari render (lihat `withStart`/`withEnd` di `source-player.tsx`).
- Ekor stderr AutoClip berisi progres yt-dlp tanpa baris baru: dipotong per 300 karakter. Barisnya per
  *potongan* berkas (2.500+ baris, masing-masing 0→100%), jadi tidak ada persentase keseluruhan yang jujur;
  yang dipakai kecepatan unduh.
- `String.matchAll` butuh regex berflag `g`; tanpa itu melempar error di handler stderr (pernah membuat teks
  progres unduhan tidak pernah muncul).
- Error di handler `data` socket tidak mematikan server dev Next, jadi bug seperti itu hanya terlihat dari
  progres yang diam.
- Caption otomatis YouTube tanpa tanda baca; kalau kualitasnya kurang untuk clip, jalur Whisper tinggal
  dipakai lagi (lepas `--no-transcribe`).
- Skrip yang memanggil modul mesin sebagai pustaka **wajib** menyetel `AUTOCLIP_DATA_DIR` sebelum mengimpor
  `backend` (perintah CLI melakukannya lewat `--data-dir`). Tanpa itu mesin mencari proyek di folder bawaan dan
  melapor "tidak ada subtitle" padahal `raw/input.srt` ada.
- Teks clip dibakar dengan satu input PNG per gambar teks. Lebih dari ±170 input → `spawn ENAMETOOLONG` (batas
  perintah Windows): filter tulis ke berkas (`-filter_complex_script`) dan jalankan ffmpeg dengan `cwd` = folder
  teksnya supaya namanya pendek.
- Jangan mengebong `loop=loop=-1:size=1` pada satu frame lalu `fps`: semua frame diberi stempel waktu sama, `fps`
  membuangnya tanpa akhir, ffmpeg mengeluarkan 0 frame selamanya (memakai 100% CPU). Itulah percobaan "satu lembar
  gambar raksasa" yang dibuang.
- Di dalam Dialog (Base UI), tombol panah dihentikan di level dokumen: pendengar keyboard di `window` fase bubble
  tidak pernah menerima mereka. Pakai fase capture (`addEventListener(..., true)`), seperti `style-dialog.tsx`.
- Server dev berhenti merespons sama sekali (0% CPU, tidak ada log) pukul ±09:19, saat uji unggah teks terputus di
  tengah; penyebabnya tidak berhasil dipastikan dari luar. Jalur yang dipakai sekarang (satu PNG per still, validasi
  terukur 242 ms untuk 93 gambar) jalan normal sebelum dan sesudahnya.
- `insertClip()` mengembalikan **id proyek**, bukan id clip; clip baru = baris terakhir `listClips(projectId)`.
  `updateClip()` menebar patch apa adanya ke kolom (validasi hanya di action).
- Kelas Tailwind untuk tinggi dari variabel layout: pakai `h-[calc(100svh-var(--…)-…)]`, bukan `h-(calc(…))`
  (yang terakhir tidak menghasilkan aturan).
- Panel dengan gulir sendiri: jangan `scrollIntoView` (menggeser halaman di belakangnya); hitung posisi dengan
  `getBoundingClientRect` terhadap wadahnya.
- Sidecar flow2api yang dibangun ulang saat mesinnya berjalan: `loadFlow2ApiConfig()` tidak lagi menyalin
  bundle ke atas file yang terkunci (dulu EPIPE di log tiap poll status). Bundle baru dipasang oleh
  `ensureRunning` saat tidak ada generasi: mesin lama dihentikan, file diganti, mesin dinyalakan (±3 dtk).
  **Menjalankan `try-flow2api.mts` ikut memicu jalur ini** — jangan jalankan saat generasi sedang berjalan di
  server dev; uji terpisah memakai `TRAKTIVA_DATA_DIR` + `FLOW2API_URL` port lain.
- Skrip `tsx` yang memanggil `process.exit` setelah request jaringan kadang berakhir dengan assertion libuv
  (`async.c`), setelah semua keluarannya — bukan kegagalan uji.
- `npm run dev` saat server lain sudah jalan di port 3000 gagal; `page.evaluate` lewat tsx: pakai arrow anonim.

## Pertanyaan terbuka untuk owner

1. Dasar branch: lanjut di atas `rifq/admin-plus`, atau rebase ke `dev`? (`CLAUDE.md` menyebut `dev`.)
2. Mesin di rilis: diunduh sekali saat fitur pertama dibuka, atau dibundel di installer (± 1 GB)?
3. Boleh memakai GPU NVIDIA pengguna untuk transkrip kalau tersedia?
