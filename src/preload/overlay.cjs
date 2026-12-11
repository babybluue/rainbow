const { contextBridge, ipcRenderer } = require('electron')

let native = null
if (process.platform === 'win32') {
  try {
    native = require('./win-native.cjs')
  } catch (error) {
    console.error(error)
  }
}

const mainPidArg = process.argv.find((arg) => arg.startsWith('--eaves-main-pid='))
const excludePids = [process.pid]
if (mainPidArg) excludePids.push(Number(mainPidArg.split('=')[1]))

let display = null

function toLocal(x, y, w = 0, h = 0) {
  if (!display) return null
  if (native && native.physical && display.phys && display.phys.width) {
    const s = display.phys.width / display.bounds.width
    return {
      x: (x - display.phys.x) / s,
      y: (y - display.phys.y) / s,
      w: w / s,
      h: h / s,
    }
  }
  return {
    x: x - display.bounds.x,
    y: y - display.bounds.y,
    w,
    h,
  }
}

function sample() {
  if (!native || !display) return null
  let list = []
  try {
    list = native.listWindows(excludePids)
  } catch {
    list = []
  }
  const W = display.bounds.width
  const H = display.bounds.height
  const windows = []
  for (let i = 0; i < list.length; i++) {
    const win = list[i]
    const p = toLocal(win.x, win.y, win.w, win.h)
    if (!p) continue
    if (p.x > W + 48 || p.y > H + 48 || p.x + p.w < -48 || p.y + p.h < -48) continue
    windows.push({ id: win.id, x: p.x, y: p.y, w: p.w, h: p.h, z: i })
  }
  let cursor = null
  try {
    const c = native.cursor()
    if (c) {
      const p = toLocal(c.x, c.y)
      if (p) cursor = { x: p.x, y: p.y }
    }
  } catch { /* cursor is optional */ }
  return { windows, cursor }
}

ipcRenderer.on('display', (_event, next) => { display = next })

contextBridge.exposeInMainWorld('eaves', {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (fn) => {
    const listener = (_event, state) => fn(state)
    ipcRenderer.on('state', listener)
    return () => ipcRenderer.removeListener('state', listener)
  },
  onWindows: (fn) => {
    const listener = (_event, payload) => fn(payload)
    ipcRenderer.on('windows', listener)
    return () => ipcRenderer.removeListener('windows', listener)
  },
  onCommand: (fn) => {
    const listener = (_event, cmd) => fn(cmd)
    ipcRenderer.on('command', listener)
    return () => ipcRenderer.removeListener('command', listener)
  },
  onDisplay: (fn) => {
    const listener = (_event, info) => fn(info)
    ipcRenderer.on('display', listener)
    return () => ipcRenderer.removeListener('display', listener)
  },
  sample,
  activity: (payload) => ipcRenderer.send('activity', payload),
})
