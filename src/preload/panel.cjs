const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('eaves', {
  getState: () => ipcRenderer.invoke('state:get'),
  toggle: (key) => ipcRenderer.invoke('state:toggle', key),
  patch: (partial) => ipcRenderer.invoke('state:patch', partial),
  command: (cmd) => ipcRenderer.invoke('state:command', cmd),
  onState: (fn) => {
    const listener = (_event, state) => fn(state)
    ipcRenderer.on('state', listener)
    return () => ipcRenderer.removeListener('state', listener)
  },
  onActivity: (fn) => {
    const listener = (_event, activity) => fn(activity)
    ipcRenderer.on('activity', listener)
    return () => ipcRenderer.removeListener('activity', listener)
  },
})
