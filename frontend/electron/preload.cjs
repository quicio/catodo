const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("catodo", {
  openLogin: (url) => ipcRenderer.invoke("open-login", url),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  onTrayToggle: (callback) => {
    const listener = () => callback();
    ipcRenderer.on("catodo:tray-toggle", listener);
    return () => ipcRenderer.removeListener("catodo:tray-toggle", listener);
  },
  pickDirectory: (options) => ipcRenderer.invoke("pick-directory", options),
  mediaKey: (key) => ipcRenderer.send("media-key", key),
  insertText: (text) => ipcRenderer.send("insert-text", text),
  setActiveChannel: (channelId) => ipcRenderer.send("set-active-channel", channelId),
  setJumpMode: (active) => ipcRenderer.send("set-jump-mode", active),
  retryBackend: () => ipcRenderer.send("retry-backend"),
  minimize: () => ipcRenderer.send("minimize-window"),
  requestQuit: () => ipcRenderer.send("request-quit"),
});
