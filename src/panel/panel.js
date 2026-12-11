import { mountPanel } from './mount.js'
import { DEFAULTS, patchState, sanitize, togglePrecip } from '../engine/weather.js'

const root = document.getElementById('app')
const params = new URLSearchParams(location.search)

if (window.eaves) {
  let state = await window.eaves.getState()
  const listeners = new Set()
  window.eaves.onState((next) => {
    state = next
    for (const fn of listeners) fn(state)
  })
  let onActivity = null
  window.eaves.onActivity((a) => onActivity && onActivity(a))
  mountPanel(root, {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      fn(state)
      return () => listeners.delete(fn)
    },
    toggle: (key) => window.eaves.toggle(key),
    patch: (partial) => window.eaves.patch(partial),
    command: (cmd) => window.eaves.command(cmd),
    subscribeActivity(fn) { onActivity = fn },
  })
} else {
  let state = sanitize({
    ...DEFAULTS,
    lang: params.get('lang') === 'en' ? 'en' : 'zh',
    precip: params.get('precip') === 'rain' ? 'rain' : params.get('precip') === 'none' ? 'none' : 'snow',
    snowWind: params.get('snowWind') === '1' || (params.get('wind') === '1' && params.get('precip') !== 'rain'),
    rainWind: params.get('rainWind') === '1' || (params.get('wind') === '1' && params.get('precip') === 'rain'),
  })
  const listeners = new Set()
  const push = () => { for (const fn of listeners) fn(state) }
  mountPanel(root, {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn)
      fn(state)
      return () => listeners.delete(fn)
    },
    toggle(key) {
      state = togglePrecip(state, key)
      push()
    },
    patch(partial) {
      state = patchState(state, partial)
      push()
    },
    command() {},
  })
}
