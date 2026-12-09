// Background mode: Traktiva keeps running in the system tray so scheduled uploads go on with the window closed.
// - closing the window hides it to the tray (the first time, a notice says so); "Keluar" in the tray menu quits;
// - it starts with Windows, hidden (`--hidden`), unless the owner switched that off in the tray menu;
// - while uploads wait or run, the PC is kept from going to sleep (the screen may still turn off);
// - quitting while an upload runs asks first: the upload would be cut off.
const { app, dialog, Menu, nativeImage, powerSaveBlocker, Tray } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const STATE = () => path.join(app.getPath("userData"), "background.json");
const read = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE(), "utf8"));
  } catch {
    return {};
  }
};
const write = (patch) => {
  try {
    fs.writeFileSync(STATE(), JSON.stringify({ ...read(), ...patch }));
  } catch {}
};

/** Was this start the hidden one at Windows login? */
const startedHidden = () => process.argv.includes("--hidden");

// starting with Windows only means something for the installed app (in dev it would register electron.exe)
const autoStart = () => app.isPackaged && app.getLoginItemSettings({ args: ["--hidden"] }).openAtLogin;
const setAutoStart = (on) => {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: on, args: ["--hidden"] });
  write({ autoStart: on });
};

/** The first run of the installed app starts with Windows from then on (the owner can switch it off in the tray). */
function firstRun() {
  if (app.isPackaged && read().autoStart === undefined) setAutoStart(true);
}

let tray = null;
let quitting = false;
let blocker = null;
let pendingOf = async () => ({ queued: 0, uploading: 0 });

/** How many uploads wait or run, from the app's own server (0 when it does not answer). */
const pending = () => pendingOf().catch(() => ({ queued: 0, uploading: 0 }));

function keepAwake(on) {
  if (on && blocker === null) blocker = powerSaveBlocker.start("prevent-app-suspension");
  if (!on && blocker !== null) {
    powerSaveBlocker.stop(blocker);
    blocker = null;
  }
}

async function quit(getWin) {
  const p = await pending();
  if (p.uploading) {
    const win = getWin();
    const r = await dialog.showMessageBox(win && !win.isDestroyed() && win.isVisible() ? win : undefined, {
      type: "warning",
      buttons: ["Keluar", "Batal"],
      defaultId: 1,
      cancelId: 1,
      title: "Upload sedang berjalan",
      message: "Ada upload yang sedang berjalan.",
      detail: "Kalau keluar sekarang, upload itu terputus dan perlu dicek di TikTok/YouTube Studio. Jadwal lain juga berhenti sampai Traktiva dibuka lagi.",
    });
    if (r.response !== 0) return;
  }
  quitting = true;
  app.quit();
}

function show(getWin) {
  const win = getWin();
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function menu(getWin) {
  return Menu.buildFromTemplate([
    { label: "Buka Traktiva", click: () => show(getWin) },
    { type: "separator" },
    ...(app.isPackaged
      ? [{ label: "Mulai otomatis saat Windows nyala", type: "checkbox", checked: !!autoStart(), click: (item) => setAutoStart(item.checked) }]
      : []),
    { type: "separator" },
    { label: "Keluar", click: () => void quit(getWin) },
  ]);
}

/**
 * Set background mode up for the main window. `getWin` returns it (it exists once the app has loaded);
 * `serverUrl` resolves to the local server's address.
 */
function setup({ icon, getWin, serverUrl }) {
  firstRun();
  pendingOf = async () => {
    const res = await fetch(`${await serverUrl}/api/uploads/pending`, { signal: AbortSignal.timeout(10_000) });
    return res.ok ? res.json() : { queued: 0, uploading: 0 };
  };
  tray = new Tray(nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
  tray.setToolTip("Traktiva");
  tray.setContextMenu(menu(getWin));
  tray.on("click", () => show(getWin));
  tray.on("right-click", () => tray.setContextMenu(menu(getWin))); // the auto-start tick may have changed

  // the PC stays awake while there is upload work; the tooltip says how much
  const check = async () => {
    const p = await pending();
    keepAwake(p.queued + p.uploading > 0);
    tray?.setToolTip(p.uploading ? "Traktiva · sedang upload" : p.queued ? `Traktiva · ${p.queued} jadwal menunggu` : "Traktiva");
  };
  setTimeout(check, 15_000);
  setInterval(check, 60_000);

  app.on("before-quit", () => {
    quitting = true;
    keepAwake(false);
  });
}

/** The main window's close button hides it to the tray instead of quitting (the app quits from the tray menu). */
function hideOnClose(win) {
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!read().toldTray && tray) {
      write({ toldTray: true });
      tray.displayBalloon({
        iconType: "info",
        title: "Traktiva tetap jalan",
        content: "Jadwal upload tetap berjalan di latar belakang. Buka lagi dari ikon Traktiva di dekat jam; keluar lewat klik kanan → Keluar.",
      });
    }
  });
}

module.exports = { setup, hideOnClose, show, startedHidden, isQuitting: () => quitting };
