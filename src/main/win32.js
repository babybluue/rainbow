import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const koffi = require('koffi')

const user32 = koffi.load('user32.dll')
const dwmapi = koffi.load('dwmapi.dll')

const RECT = koffi.struct('EAVES_RECT', {
  left: 'int32_t',
  top: 'int32_t',
  right: 'int32_t',
  bottom: 'int32_t',
})
const POINT = koffi.struct('EAVES_POINT', { x: 'int32_t', y: 'int32_t' })
const HWND = koffi.pointer('EAVES_HWND', koffi.opaque())

const GetTopWindow = user32.func('GetTopWindow', HWND, [HWND])
const GetWindow = user32.func('GetWindow', HWND, [HWND, 'uint32_t'])
const IsWindowVisible = user32.func('IsWindowVisible', 'int32_t', [HWND])
const IsIconic = user32.func('IsIconic', 'int32_t', [HWND])
const GetWindowLongW = user32.func('GetWindowLongW', 'int32_t', [HWND, 'int32_t'])
const GetWindowTextLengthW = user32.func('GetWindowTextLengthW', 'int32_t', [HWND])
const GetWindowThreadProcessId = user32.func('GetWindowThreadProcessId', 'uint32_t', [HWND, koffi.out(koffi.pointer('uint32_t'))])
const GetClassNameW = user32.func('GetClassNameW', 'int32_t', [HWND, 'void *', 'int32_t'])
const GetWindowRect = user32.func('GetWindowRect', 'int32_t', [HWND, koffi.out(koffi.pointer(RECT))])
const GetCursorPos = user32.func('GetCursorPos', 'int32_t', [koffi.out(koffi.pointer(POINT))])
const DwmRect = dwmapi.func('DwmGetWindowAttribute', 'int32_t', [HWND, 'uint32_t', koffi.out(koffi.pointer(RECT)), 'uint32_t'])
const DwmU32 = dwmapi.func('DwmGetWindowAttribute', 'int32_t', [HWND, 'uint32_t', koffi.out(koffi.pointer('uint32_t')), 'uint32_t'])

const GW_HWNDNEXT = 2
const GWL_STYLE = -16
const GWL_EXSTYLE = -20
const WS_CHILD = 0x40000000
const WS_EX_TOOLWINDOW = 0x00000080
const WS_EX_APPWINDOW = 0x00040000
const WS_EX_TRANSPARENT = 0x00000020
const WS_EX_NOACTIVATE = 0x08000000
const DWMWA_EXTENDED_FRAME_BOUNDS = 9
const DWMWA_CLOAKED = 14

const SKIP = new Set([
  'Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'NotifyIconOverflowWindow',
  'Windows.UI.Core.CoreWindow', 'XamlExplorerHostIslandWindow', 'TopLevelWindowForOverflowXamlIsland',
  'Xaml_WindowedPopupClass', 'ForegroundStaging', 'MultitaskingViewFrame', 'TaskListThumbnailWnd',
])

const rect = {}
const point = {}
const cloaked = [0]
const pidOut = [0]
const classBuf = Buffer.alloc(512)

function className(hwnd) {
  const n = GetClassNameW(hwnd, classBuf, 256)
  return n > 0 ? classBuf.toString('utf16le', 0, n * 2) : ''
}

export function listWindows({ excludePid } = {}) {
  const out = []
  let hwnd = GetTopWindow(null)
  for (let guard = 0; hwnd && guard < 4000; guard++) {
    const next = GetWindow(hwnd, GW_HWNDNEXT)
    try {
      if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) continue
      const style = GetWindowLongW(hwnd, GWL_STYLE)
      if (style & WS_CHILD) continue
      const ex = GetWindowLongW(hwnd, GWL_EXSTYLE)
      if ((ex & WS_EX_TOOLWINDOW) && !(ex & WS_EX_APPWINDOW)) continue
      if (ex & WS_EX_TRANSPARENT) continue
      if ((ex & WS_EX_NOACTIVATE) && !(ex & WS_EX_APPWINDOW)) continue
      if (DwmU32(hwnd, DWMWA_CLOAKED, cloaked, 4) === 0 && cloaked[0] !== 0) continue
      if (GetWindowTextLengthW(hwnd) <= 0) continue
      GetWindowThreadProcessId(hwnd, pidOut)
      if (excludePid && pidOut[0] === excludePid) continue
      const cls = className(hwnd)
      if (SKIP.has(cls)) continue
      let ok = DwmRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rect, 16) === 0
      if (!ok) ok = !!GetWindowRect(hwnd, rect)
      if (!ok) continue
      const w = rect.right - rect.left
      const h = rect.bottom - rect.top
      if (w < 100 || h < 48) continue
      out.push({
        id: Number(koffi.address(hwnd)),
        x: rect.left,
        y: rect.top,
        w,
        h,
        physical: true,
      })
    } finally {
      hwnd = next
    }
  }
  return out
}

export function cursorPos() {
  if (!GetCursorPos(point)) return null
  return { x: point.x, y: point.y, physical: true }
}
