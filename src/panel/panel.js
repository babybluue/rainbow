import { mountPanel } from './mount.js'
import { DEFAULTS, patchState, sanitize, togglePrecip, toggleWind } from '../engine/weather.js'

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
    precip: params.get('precip') === 'rain' ? 'rain' : 'snow',
    wind: params.get('wind') === '1',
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
      if (key === 'wind') state = toggleWind(state)
      else state = togglePrecip(state, key)
      push()
    },
    patch(partial) {
      state = patchState(state, partial)
      push()
    },
    command() {},
  })
}
