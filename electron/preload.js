const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("cortexDesktop", {
  isDesktop: true,
  platform: process.platform,
  openVaultFolder: () => ipcRenderer.invoke("open-vault-folder"),
  openDataFolder: () => ipcRenderer.invoke("open-data-folder"),
  getDesktopInfo: () => ipcRenderer.invoke("get-desktop-info"),
  setWindowTheme: (mode) => ipcRenderer.invoke("set-window-theme", mode),
  openLocalFileDialog: () => ipcRenderer.invoke("open-local-file-dialog"),
  saveLocalFile: (filePath, content) =>
    ipcRenderer.invoke("save-local-file", { filePath, content }),
  onExternalFileOpened: (cb) => {
    const handler = (_ev, payload) => cb(payload);
    ipcRenderer.on("external-file-opened", handler);
    return () => ipcRenderer.removeListener("external-file-opened", handler);
  },
});
