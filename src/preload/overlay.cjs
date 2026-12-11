const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('eaves', {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (fn) => {
    const listener = (_event, state) => fn(state)
    ipcRenderer.on('state', listener)
    return () => ipcRenderer.removeListener('state', listener)
  },
  onWindows: (fn) => {
    const listener = (_event, windows) => fn(windows)
    ipcRenderer.on('windows', listener)
    return () => ipcRenderer.removeListener('windows', listener)
  },
  onCommand: (fn) => {
    const listener = (_event, cmd) => fn(cmd)
    ipcRenderer.on('command', listener)
    return () => ipcRenderer.removeListener('command', listener)
  },
  activity: (payload) => ipcRenderer.send('activity', payload),
})
