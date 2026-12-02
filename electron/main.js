const { app, BrowserWindow, Menu, shell, ipcMain, nativeTheme, dialog } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const net = require("node:net");
const http = require("node:http");
const { fork } = require("node:child_process");

let mainWindow = null;
let serverProcess = null;
const allowedExternalFiles = new Set();
let pendingExternalFile = null;

function isMarkdownLikeFile(filePath) {
  return /\.(md|markdown|txt)$/i.test(String(filePath || ""));
}

function readExternalMarkdownFile(filePath) {
  const resolved = path.resolve(filePath);
  if (!isMarkdownLikeFile(resolved) || !fs.existsSync(resolved)) return null;
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size > 10 * 1024 * 1024) return null;
  allowedExternalFiles.add(resolved);
  return {
    filePath: resolved,
    name: path.basename(resolved),
    content: fs.readFileSync(resolved, "utf8"),
  };
}

function sendExternalFileToRenderer(filePath) {
  const payload = readExternalMarkdownFile(filePath);
  if (!payload) return false;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    mainWindow.webContents.send("external-file-opened", payload);
  } else {
    pendingExternalFile = payload;
  }
  return true;
}

function extractMarkdownArg(argv) {
  for (const arg of argv || []) {
    if (!arg || arg.startsWith("-")) continue;
    if (isMarkdownLikeFile(arg) && fs.existsSync(arg)) {
      return path.resolve(arg);
    }
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          retry();
        }
      });
      req.on("error", () => retry());
      req.end();
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timeout waiting for internal server at ${url}`));
      } else {
        setTimeout(check, 250);
      }
    };
    check();
  });
}

function resolveDataDir() {
  if (process.env.CORTEX_DATA_DIR?.trim()) {
    return path.resolve(process.env.CORTEX_DATA_DIR.trim());
  }
  // Store user notes in Documents/CortexMD by default so they are easily accessible in Windows Explorer
  const docs = app.getPath("documents");
  const dataDir = path.join(docs, "CortexMD");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, "vaults"), { recursive: true });
  fs.mkdirSync(path.join(dataDir, "backups"), { recursive: true });
  return dataDir;
}

function resolveServerPath() {
  if (app.isPackaged) {
    const packagedPath = path.join(process.resourcesPath, "standalone", "server.js");
    if (fs.existsSync(packagedPath)) return packagedPath;
  }
  return path.join(__dirname, "..", ".next", "standalone", "server.js");
}

async function startServer() {
  const isDev = process.env.ELECTRON_DEV === "true";
  if (isDev) {
    // In dev mode, connect directly to running next dev server
    return process.env.DEV_SERVER_URL || "http://localhost:3000";
  }

  const port = await getFreePort();
  const dataDir = resolveDataDir();
  const serverPath = resolveServerPath();

  if (!fs.existsSync(serverPath)) {
    throw new Error(
      `Standalone server file not found at ${serverPath}. Please build the project first with npm run build.`,
    );
  }

  const serverEnv = {
    ...process.env,
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    NODE_ENV: "production",
    STANDALONE_DESKTOP: "true",
    DESKTOP_AUTO_LOGIN: "true",
    CORTEX_DATA_DIR: dataDir,
  };

  process.env.CORTEX_DATA_DIR = dataDir;

  serverProcess = fork(serverPath, [], {
    env: serverEnv,
    stdio: "inherit",
  });

  serverProcess.on("exit", (code) => {
    if (code !== 0 && !app.isQuitting) {
      console.error(`CortexMD background server exited with code ${code}`);
    }
  });

  const targetUrl = `http://127.0.0.1:${port}`;
  await waitForServer(`${targetUrl}/api/health`);
  return targetUrl;
}

function setupIpc(dataDir) {
  ipcMain.handle("open-vault-folder", async () => {
    const vaultsDir = path.join(dataDir, "vaults");
    fs.mkdirSync(vaultsDir, { recursive: true });
    await shell.openPath(vaultsDir);
    return true;
  });

  ipcMain.handle("open-data-folder", async () => {
    await shell.openPath(dataDir);
    return true;
  });

  ipcMain.handle("get-desktop-info", () => {
    return {
      isDesktop: true,
      dataDir,
      version: app.getVersion(),
    };
  });

  ipcMain.handle("open-local-file-dialog", async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: "Open Markdown File",
      properties: ["openFile"],
      filters: [
        { name: "Markdown Files", extensions: ["md", "markdown", "txt"] },
      ],
    });
    if (res.canceled || !res.filePaths?.[0]) {
      return { canceled: true };
    }
    const payload = readExternalMarkdownFile(res.filePaths[0]);
    if (!payload) return { canceled: true };
    return { canceled: false, ...payload };
  });

  ipcMain.handle("save-local-file", async (_ev, { filePath, content }) => {
    try {
      const resolved = path.resolve(String(filePath || ""));
      if (!allowedExternalFiles.has(resolved) || !isMarkdownLikeFile(resolved)) {
        return { ok: false, error: "File path is not an authorized open Markdown file" };
      }
      fs.writeFileSync(resolved, String(content ?? ""), "utf8");
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Failed to save file" };
    }
  });
}

function buildMenu(dataDir) {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Bestand",
      submenu: [
        {
          label: "Open Local Markdown File…",
          accelerator: "CmdOrCtrl+Shift+O",
          click: async () => {
            const res = await dialog.showOpenDialog(mainWindow, {
              title: "Open Markdown File",
              properties: ["openFile"],
              filters: [
                { name: "Markdown Files", extensions: ["md", "markdown", "txt"] },
              ],
            });
            if (!res.canceled && res.filePaths?.[0]) {
              sendExternalFileToRenderer(res.filePaths[0]);
            }
          },
        },
        {
          label: "Open Kluis in Verkenner",
          accelerator: "CmdOrCtrl+O",
          click: () => {
            const vaultsDir = path.join(dataDir, "vaults");
            fs.mkdirSync(vaultsDir, { recursive: true });
            shell.openPath(vaultsDir);
          },
        },
        {
          label: "Open Data Map",
          click: () => {
            shell.openPath(dataDir);
          },
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit", label: "Afsluiten" },
      ],
    },
    {
      label: "Bewerken",
      submenu: [
        { role: "undo", label: "Ongedaan maken" },
        { role: "redo", label: "Opnieuw uitvoeren" },
        { type: "separator" },
        { role: "cut", label: "Knippen" },
        { role: "copy", label: "Kopiëren" },
        { role: "paste", label: "Plakken" },
        { role: "selectAll", label: "Alles selecteren" },
      ],
    },
    {
      label: "Beeld",
      submenu: [
        { role: "reload", label: "Herladen" },
        { role: "forceReload", label: "Geforceerd herladen" },
        { role: "toggleDevTools", label: "Ontwikkelhulpprogramma's" },
        { type: "separator" },
        { role: "resetZoom", label: "Oorspronkelijke zoom" },
        { role: "zoomIn", label: "Inzoomen" },
        { role: "zoomOut", label: "Uitzoomen" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Volledig scherm" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "CortexMD Documentatie",
          click: () => {
            shell.openExternal("https://github.com/LukaG712/CortexMD");
          },
        },
        {
          label: "Over CortexMD",
          click: () => {
            const { dialog } = require("electron");
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "Over CortexMD",
              message: "CortexMD Standalone Desktop",
              detail: `Versie ${app.getVersion()}\nOffline Markdown & AI Knowledge Platform\nOpslaglocatie: ${dataDir}`,
            });
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

async function createWindow() {
  const dataDir = resolveDataDir();
  setupIpc(dataDir);
  buildMenu(dataDir);

  nativeTheme.themeSource = "system";

  const getOverlayColors = () =>
    nativeTheme.shouldUseDarkColors
      ? { color: "#111111", symbolColor: "#f5f5f5", height: 44 }
      : { color: "#fafafa", symbolColor: "#111111", height: 44 };

  const isMac = process.platform === "darwin";

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    title: "CortexMD",
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    ...(isMac ? {} : { titleBarOverlay: getOverlayColors() }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const syncWindowTheme = (themeMode) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const isDark =
      themeMode === "carbon"
        ? true
        : themeMode === "white"
          ? false
          : nativeTheme.shouldUseDarkColors;
    mainWindow.setBackgroundColor(isDark ? "#0a0a0a" : "#ffffff");
    if (!isMac && typeof mainWindow.setTitleBarOverlay === "function") {
      mainWindow.setTitleBarOverlay({
        color: isDark ? "#111111" : "#fafafa",
        symbolColor: isDark ? "#f5f5f5" : "#111111",
        height: 44,
      });
    }
  };

  nativeTheme.on("updated", () => syncWindowTheme("system"));

  ipcMain.removeHandler("set-window-theme");
  ipcMain.handle("set-window-theme", (_ev, mode) => {
    syncWindowTheme(mode);
    return true;
  });

  // Handle external links in native system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("http:") || url.startsWith("https:")) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return { action: "allow" };
  });

  mainWindow.webContents.on("did-finish-load", () => {
    if (pendingExternalFile && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("external-file-opened", pendingExternalFile);
      pendingExternalFile = null;
    }
  });

  const appUrl = await startServer();
  await mainWindow.loadURL(appUrl);

  const startupMd = extractMarkdownArg(process.argv.slice(1));
  if (startupMd) {
    sendExternalFileToRenderer(startupMd);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.on("open-file", (event, filePath) => {
  event.preventDefault();
  sendExternalFileToRenderer(filePath);
});

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", (_ev, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const mdArg = extractMarkdownArg(argv);
    if (mdArg) {
      sendExternalFileToRenderer(mdArg);
    }
  });

  app.whenReady().then(async () => {
    try {
      await createWindow();
    } catch (err) {
      console.error("Failed to start CortexMD Desktop:", err);
      app.quit();
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

function cleanUpServer() {
  if (serverProcess) {
    try {
      serverProcess.kill("SIGTERM");
    } catch {
      // ignore
    }
    serverProcess = null;
  }
}

app.on("before-quit", () => {
  app.isQuitting = true;
  cleanUpServer();
});

app.on("window-all-closed", () => {
  cleanUpServer();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
