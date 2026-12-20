const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("roleNegarSetup", {
  onInitial(callback) {
    ipcRenderer.once("setup:initial", (_event, value) => callback(value));
  },
  testServer(serverUrl) {
    return ipcRenderer.invoke("setup:test-server", serverUrl);
  },
  connect(serverUrl) {
    return ipcRenderer.invoke("setup:connect", serverUrl);
  },
});
