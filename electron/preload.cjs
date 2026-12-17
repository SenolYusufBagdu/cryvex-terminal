// SPDX-License-Identifier: Apache-2.0
// CRYVEX TERMINAL - preload. contextIsolation açık; renderer'a yalnızca asgari, güvenli yüzey açılır.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('bgd', {
  platform: process.platform,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome },
  updater: {
    state: () => ipcRenderer.invoke('bgd:update:state'),
    check: () => ipcRenderer.invoke('bgd:update:check'),
    download: () => ipcRenderer.invoke('bgd:update:download'),
    install: () => ipcRenderer.invoke('bgd:update:install'),
    setPrefs: (p) => ipcRenderer.invoke('bgd:update:prefs', p),
    onChange: (cb) => { const h = (_e, s) => cb(s); ipcRenderer.on('bgd:update', h); return () => ipcRenderer.removeListener('bgd:update', h) },
  },
  window: {
    minimize: () => ipcRenderer.send('bgd:win', 'minimize'),
    maximize: () => ipcRenderer.send('bgd:win', 'maximize'),
    fullscreen: () => ipcRenderer.send('bgd:win', 'fullscreen'),
    close: () => ipcRenderer.send('bgd:win', 'close'),
    isMaximized: () => ipcRenderer.invoke('bgd:isMaximized'),
    onMaximizeChange: (cb) => {
      const h = (_e, v) => cb(!!v)
      ipcRenderer.on('bgd:maximized', h)
      return () => ipcRenderer.removeListener('bgd:maximized', h)
    },
  },
})
