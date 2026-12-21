const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('sealJob', {
  take: () => ipcRenderer.invoke('seal:take'),
  finish: (result) => ipcRenderer.send('seal:finish', result),
})
