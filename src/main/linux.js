import { execFileSync } from 'node:child_process'

// ponytail: wmctrl has no z-order or per-monitor DPI. Windows uses Win32 instead.
export function listWindows({ excludePid } = {}) {
  let text = ''
  try {
    text = execFileSync('wmctrl', ['-lpG'], { encoding: 'utf8' })
  } catch {
    return []
  }
  const out = []
  for (const line of text.split('\n')) {
    const m = line.match(/^(\S+)\s+(\S+)\s+(\d+)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/)
    if (!m) continue
    const pid = Number(m[3])
    if (excludePid && pid === excludePid) continue
    const w = Number(m[6])
    const h = Number(m[7])
    const title = (m[9] || '').trim()
    if (w < 100 || h < 48) continue
    if (title === 'eaves-overlay' || title === '檐上' || title === 'Eaves') continue
    out.push({
      id: m[1],
      x: Number(m[4]),
      y: Number(m[5]),
      w,
      h,
      physical: false,
    })
  }
  return out
}
