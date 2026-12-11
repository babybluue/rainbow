import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, screen } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { duePlow, patchState, sanitize, togglePrecip, toggleWind } from '../engine/weather.js'
import { cursorPoint, demoWindows, listWindows, toLocal, virtualBounds } from './winlist.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const demo = process.argv.includes('--demo')

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
if (process.platform === 'linux') app.commandLine.appendSwitch('enable-transparent-visuals')

let state = sanitize({ lastPlow: Date.now() })
let overlay = null
let panel = null
let tray = null
let quitting = false

function settingsFile() {
  return path.join(app.getPath('userData'), 'settings.json')
}

function loadState() {
  try {
    return sanitize(JSON.parse(fs.readFileSync(settingsFile(), 'utf8')))
  } catch {
    return sanitize({ lastPlow: Date.now() })
  }
}

function save() {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true })
  fs.writeFileSync(settingsFile(), JSON.stringify(state))
}

function broadcast() {
  for (const win of [overlay, panel]) {
    if (win && !win.isDestroyed()) win.webContents.send('state', state)
  }
  rebuildTray()
}

function showPanel() {
  if (!panel || panel.isDestroyed()) return
  panel.show()
  panel.focus()
}

function command(cmd) {
  if (cmd === 'dispatch') state = patchState(state, { lastPlow: Date.now() })
  save()
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send('command', cmd)
  broadcast()
}

function applyToggle(key) {
  if (key === 'snowWind' || key === 'rainWind' || key === 'wind') {
    const kind = key === 'rainWind' || (key === 'wind' && state.precip === 'rain') ? 'rain' : 'snow'
    state = toggleWind(state, kind)
  } else if (key === 'rain' || key === 'snow') state = togglePrecip(state, key)
  save()
  broadcast()
  return state
}

function trayImage() {
  const file = path.join(__dirname, '../../build/tray.png')
  if (fs.existsSync(file)) return nativeImage.createFromPath(file)
  return nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAATElEQVR4nO3OMQEAIAzAsPZv4sNCBE1n7gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH4G4gAB0q6m2QAAAABJRU5ErkJggg==')
}

function rebuildTray() {
  if (!tray) return
  const zh = state.lang !== 'en'
  tray.setToolTip(zh ? '檐上' : 'Eaves')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: zh ? '打开设置' : 'Settings', click: showPanel },
    { type: 'separator' },
    { label: zh ? '下雪' : 'Snow', type: 'checkbox', checked: state.precip === 'snow', click: () => applyToggle('snow') },
    { label: zh ? '下雪时刮风' : 'Wind with snow', type: 'checkbox', checked: !!state.snowWind, click: () => applyToggle('snowWind') },
    { label: zh ? '下雨' : 'Rain', type: 'checkbox', checked: state.precip === 'rain', click: () => applyToggle('rain') },
    { label: zh ? '下雨时刮风' : 'Wind with rain', type: 'checkbox', checked: !!state.rainWind, click: () => applyToggle('rainWind') },
    { type: 'separator' },
    { label: zh ? '立即出动清雪车' : 'Send plows', click: () => command('dispatch') },
    { label: zh ? '融化积雪' : 'Melt snow', click: () => command('melt') },
    { type: 'separator' },
    { label: zh ? '退出' : 'Quit', click: () => { quitting = true; app.quit() } },
  ]))
}

function createOverlay() {
  const bounds = virtualBounds(screen)
  overlay = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    hasShadow: false,
    show: false,
    title: 'eaves-overlay',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, '../preload/overlay.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  overlay.setIgnoreMouseEvents(true)
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  overlay.loadFile(path.join(__dirname, '../overlay/index.html'))
  overlay.once('ready-to-show', () => overlay.show())
}

function createPanel() {
  panel = new BrowserWindow({
    width: 400,
    height: 920,
    show: false,
    autoHideMenuBar: true,
    title: '檐上',
    backgroundColor: '#10151c',
    webPreferences: {
      preload: path.join(__dirname, '../preload/panel.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  panel.loadFile(path.join(__dirname, '../panel/index.html'))
  panel.on('close', (event) => {
    if (!quitting) {
      event.preventDefault()
      panel.hide()
    }
  })
}

async function publishWindows() {
  if (!overlay || overlay.isDestroyed()) return
  const bounds = overlay.getBounds()
  let list = []
  if (demo) list = demoWindows(bounds.width, bounds.height)
  else {
    try {
      list = await listWindows({ excludePid: process.pid })
    } catch (error) {
      console.error(error)
    }
  }
  let cursor = null
  try {
    const point = await cursorPoint()
    if (point) {
      const local = toLocal({ id: 'cursor', x: point.x, y: point.y, w: 1, h: 1, physical: !!point.physical }, bounds, screen)
      cursor = { x: local.x, y: local.y }
    }
  } catch (error) {
    console.error(error)
  }
  overlay.webContents.send('windows', { windows: list.map((rect) => toLocal(rect, bounds, screen)), cursor })
}

let publishing = false
async function publishSoon() {
  if (publishing) return
  publishing = true
  try {
    await publishWindows()
  } finally {
    publishing = false
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()

app.on('second-instance', () => showPanel())

app.whenReady().then(() => {
  state = loadState()
  if (!state.lastPlow) {
    state = patchState(state, { lastPlow: Date.now() })
    save()
  }
  createOverlay()
  createPanel()
  tray = new Tray(trayImage())
  tray.on('click', showPanel)
  rebuildTray()
  ipcMain.handle('state:get', () => state)
  ipcMain.handle('state:toggle', (_event, key) => applyToggle(key))
  ipcMain.handle('state:patch', (_event, partial) => {
    state = patchState(state, partial)
    save()
    broadcast()
    return state
  })
  ipcMain.handle('state:command', (_event, cmd) => {
    command(cmd)
    return state
  })
  ipcMain.on('activity', (_event, activity) => {
    if (panel && !panel.isDestroyed()) panel.webContents.send('activity', activity)
  })
  setInterval(publishSoon, process.platform === 'win32' ? 16 : 100)
  setInterval(() => {
    if (!duePlow(state, Date.now())) return
    command('dispatch')
  }, 8000)
  setTimeout(() => {
    publishWindows()
    showPanel()
  }, process.platform === 'linux' ? 400 : 80)
  screen.on('display-metrics-changed', () => {
    if (!overlay || overlay.isDestroyed()) return
    overlay.setBounds(virtualBounds(screen))
  })
})

app.on('window-all-closed', () => {})
app.on('before-quit', () => { quitting = true })
