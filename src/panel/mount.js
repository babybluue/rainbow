const COPY = {
  zh: {
    title: '檐上',
    tag: '雨雪落在窗沿上',
    weather: '天气',
    snow: '下雪',
    rain: '下雨',
    snowSub: '窗沿积雪',
    rainSub: '雨丝与飞溅',
    intensity: '降水强度',
    snowWind: '下雪时刮风',
    rainWind: '下雨时刮风',
    snowWindStrength: '雪的风力',
    rainWindStrength: '雨的风力',
    snowWindDir: '雪的风向',
    rainWindDir: '雨的风向',
    auto: '自然',
    left: '向左',
    right: '向右',
    sound: '声音',
    volume: '音量',
    vehicleSound: '清雪车引擎声',
    follow: '雨声随雨势，风声随风力。',
    pile: '积雪',
    accum: '堆积速度',
    maxWindow: '窗沿厚度',
    maxGround: '地面厚度',
    meltInRain: '下雨时慢慢融化',
    melt: '融化积雪',
    plow: '清雪车',
    plowAuto: '到点自动出动',
    every: '间隔',
    min: '分钟',
    speed: '车速',
    dispatch: '立即出动',
    picture: '画面',
    droplets: '玻璃上的水滴',
    ripples: '落地涟漪',
    quality: '画质',
    smooth: '流畅',
    balanced: '均衡',
    saver: '省电',
    off: '天气关闭',
    raining: '正在下雨',
    snowing: '正在下雪',
    withWind: '，有风',
    working: '清雪车正在作业',
    trucks: '辆',
    depth: '最厚积雪',
    rule: '雨和雪不会同时下。风不是单独的天气，它写在雨和雪各自的设置里，只在那种天气开着的时候吹。',
    hint: '关闭此窗口后，程序仍在托盘里。',
  },
  en: {
    title: 'Eaves',
    tag: 'Rain and snow on the ledges',
    weather: 'Weather',
    snow: 'Snow',
    rain: 'Rain',
    snowSub: 'Drifts',
    rainSub: 'Splashes',
    intensity: 'Intensity',
    snowWind: 'Wind with snow',
    rainWind: 'Wind with rain',
    snowWindStrength: 'Snow wind',
    rainWindStrength: 'Rain wind',
    snowWindDir: 'Snow direction',
    rainWindDir: 'Rain direction',
    auto: 'Natural',
    left: 'Left',
    right: 'Right',
    sound: 'Sound',
    volume: 'Volume',
    vehicleSound: 'Plow engine',
    follow: 'Rain loudness follows intensity. Wind loudness follows strength.',
    pile: 'Drifts',
    accum: 'Build-up',
    maxWindow: 'Ledge depth',
    maxGround: 'Ground depth',
    meltInRain: 'Melt while it rains',
    melt: 'Melt snow',
    plow: 'Snowplows',
    plowAuto: 'Dispatch on a timer',
    every: 'Interval',
    min: 'min',
    speed: 'Speed',
    dispatch: 'Send now',
    picture: 'Picture',
    droplets: 'Droplets on glass',
    ripples: 'Ripples',
    quality: 'Quality',
    smooth: 'Smooth',
    balanced: 'Balanced',
    saver: 'Saver',
    off: 'Weather off',
    raining: 'Raining',
    snowing: 'Snowing',
    withWind: ', windy',
    working: 'Plows are out',
    trucks: 'plows',
    depth: 'Deepest drift',
    rule: 'Rain and snow never run together. Wind is not its own weather: each of rain and snow has its own wind, and it only blows while that weather is on.',
    hint: 'Closing this window leaves the app in the tray.',
  },
}

function el(tag, attrs, text) {
  const node = document.createElement(tag)
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v
      else node.setAttribute(k, v)
    }
  }
  if (text != null) node.textContent = text
  return node
}

export function mountPanel(root, bus) {
  root.classList.add('eaves-panel')
  root.replaceChildren()
  const t = () => COPY[bus.getState().lang === 'en' ? 'en' : 'zh']
  const head = el('div', { class: 'head' })
  const titles = el('div')
  const h1 = el('h1')
  const tag = el('p', { class: 'tag' })
  titles.append(h1, tag)
  const lang = el('div', { class: 'lang' })
  const zh = el('button', { type: 'button' }, '中文')
  const en = el('button', { type: 'button' }, 'EN')
  lang.append(zh, en)
  head.append(titles, lang)
  const status = el('div', { class: 'status' })
  const toggles = el('div', { class: 'toggles' })
  const bSnow = el('button', { type: 'button', class: 'toggle snow' })
  const bRain = el('button', { type: 'button', class: 'toggle rain' })
  toggles.append(bSnow, bRain)

  const sec = (title) => {
    const s = el('section')
    const h = el('h2')
    h.dataset.k = title
    s.append(h)
    return s
  }
  const weather = sec('weather')
  const sound = sec('sound')
  const pile = sec('pile')
  const plow = sec('plow')
  const picture = sec('picture')

  const labelKey = { accumulation: 'accum', plowEvery: 'every', plowSpeed: 'speed' }
  const copyKey = (key) => labelKey[key] || key
  function slider(key, min = '0', max = '1', step = '0.01') {
    const input = el('input', { type: 'range', min, max, step, id: key })
    const label = el('label', { class: 'row', for: key })
    const name = el('span')
    name.dataset.k = copyKey(key)
    label.append(name, input)
    input.addEventListener('input', () => bus.patch({ [key]: Number(input.value) }))
    return { label, input, name }
  }
  function select(key, options) {
    const input = el('select', { id: key })
    for (const opt of options) input.append(el('option', { value: opt }, opt))
    const label = el('label', { class: 'row', for: key })
    const name = el('span')
    name.dataset.k = copyKey(key)
    label.append(name, input)
    input.addEventListener('change', () => {
      const n = Number(input.value)
      bus.patch({ [key]: Number.isFinite(n) && input.value !== 'auto' && input.value !== 'left' && input.value !== 'right' && input.value !== 'smooth' && input.value !== 'balanced' && input.value !== 'saver' ? n : input.value })
    })
    return { label, input, name }
  }
  function check(key) {
    const input = el('input', { type: 'checkbox', id: key })
    const label = el('label', { for: key })
    const name = el('span')
    name.dataset.k = copyKey(key)
    label.append(input, name)
    input.addEventListener('change', () => bus.patch({ [key]: input.checked }))
    return { label, input, name }
  }

  const intensity = slider('intensity')
  const snowWind = check('snowWind')
  const snowWindStrength = slider('snowWindStrength')
  const snowWindDir = select('snowWindDir', ['auto', 'left', 'right'])
  const rainWind = check('rainWind')
  const rainWindStrength = slider('rainWindStrength')
  const rainWindDir = select('rainWindDir', ['auto', 'left', 'right'])
  const snowWindBox = el('div', { class: 'checks' })
  const rainWindBox = el('div', { class: 'checks' })
  snowWindBox.append(snowWind.label)
  rainWindBox.append(rainWind.label)
  weather.append(intensity.label, snowWindBox, snowWindStrength.label, snowWindDir.label, rainWindBox, rainWindStrength.label, rainWindDir.label)

  const volume = slider('volume')
  const vehicleSound = check('vehicleSound')
  const follow = el('p', { class: 'hint' })
  const checksSound = el('div', { class: 'checks' })
  checksSound.append(vehicleSound.label)
  sound.append(volume.label, checksSound, follow)

  const accumulation = slider('accumulation')
  const maxWindow = slider('maxWindow')
  const maxGround = slider('maxGround')
  const meltInRain = check('meltInRain')
  const melt = el('button', { type: 'button', class: 'act' })
  const pileChecks = el('div', { class: 'checks' })
  pileChecks.append(meltInRain.label)
  pile.append(accumulation.label, maxWindow.label, maxGround.label, pileChecks, melt)

  const plowAuto = check('plowAuto')
  const plowEvery = select('plowEvery', ['15', '30', '60', '120'])
  const plowSpeed = slider('plowSpeed')
  const dispatch = el('button', { type: 'button', class: 'act primary' })
  const plowChecks = el('div', { class: 'checks' })
  plowChecks.append(plowAuto.label)
  plow.append(plowChecks, plowEvery.label, plowSpeed.label, dispatch)

  const droplets = check('droplets')
  const ripples = check('ripples')
  const quality = select('quality', ['smooth', 'balanced', 'saver'])
  const picChecks = el('div', { class: 'checks' })
  picChecks.append(droplets.label, ripples.label)
  picture.append(picChecks, quality.label)

  const rule = el('p', { class: 'rule' })
  const hint = el('p', { class: 'hint' })
  root.append(head, status, toggles, weather, sound, pile, plow, picture, rule, hint)

  bSnow.addEventListener('click', () => bus.toggle('snow'))
  bRain.addEventListener('click', () => bus.toggle('rain'))
  zh.addEventListener('click', () => bus.patch({ lang: 'zh' }))
  en.addEventListener('click', () => bus.patch({ lang: 'en' }))
  melt.addEventListener('click', () => bus.command('melt'))
  dispatch.addEventListener('click', () => bus.command('dispatch'))

  let activity = null
  function paint() {
    const s = bus.getState()
    const c = COPY[s.lang === 'en' ? 'en' : 'zh']
    h1.textContent = c.title
    tag.textContent = c.tag
    zh.setAttribute('aria-pressed', s.lang === 'zh' ? 'true' : 'false')
    en.setAttribute('aria-pressed', s.lang === 'en' ? 'true' : 'false')
    const fillToggle = (btn, on, name, sub) => {
      btn.setAttribute('aria-pressed', on ? 'true' : 'false')
      btn.replaceChildren(el('b', null, name), el('small', null, sub))
    }
    fillToggle(bSnow, s.precip === 'snow', c.snow, c.snowSub)
    fillToggle(bRain, s.precip === 'rain', c.rain, c.rainSub)
    const blowing = (s.precip === 'snow' && s.snowWind) || (s.precip === 'rain' && s.rainWind)
    let line = s.precip === 'rain' ? c.raining : s.precip === 'snow' ? c.snowing : c.off
    if (blowing) line += c.withWind
    if (activity && activity.trucks > 0) line += ` · ${c.working} ${activity.trucks} ${c.trucks}`
    else if (activity && activity.depth > 2) line += ` · ${c.depth} ${activity.depth}px`
    status.textContent = line
    for (const node of root.querySelectorAll('[data-k]')) node.textContent = c[node.dataset.k] || node.dataset.k
    const setRange = (input, value) => {
      if (document.activeElement !== input) input.value = String(value)
    }
    setRange(intensity.input, s.intensity)
    snowWind.input.checked = s.snowWind
    rainWind.input.checked = s.rainWind
    setRange(snowWindStrength.input, s.snowWindStrength)
    setRange(rainWindStrength.input, s.rainWindStrength)
    snowWindStrength.input.disabled = !s.snowWind
    rainWindStrength.input.disabled = !s.rainWind
    snowWindDir.input.value = s.snowWindDir
    rainWindDir.input.value = s.rainWindDir
    snowWindDir.input.disabled = !s.snowWind
    rainWindDir.input.disabled = !s.rainWind
    setRange(volume.input, s.volume)
    setRange(accumulation.input, s.accumulation)
    setRange(maxWindow.input, s.maxWindow)
    setRange(maxGround.input, s.maxGround)
    setRange(plowSpeed.input, s.plowSpeed)
    vehicleSound.input.checked = s.vehicleSound
    meltInRain.input.checked = s.meltInRain
    plowAuto.input.checked = s.plowAuto
    droplets.input.checked = s.droplets
    ripples.input.checked = s.ripples
    plowEvery.input.value = String(s.plowEvery)
    quality.input.value = s.quality
    for (const opt of snowWindDir.input.options) opt.textContent = c[opt.value] || opt.value
    for (const opt of rainWindDir.input.options) opt.textContent = c[opt.value] || opt.value
    for (const opt of quality.input.options) opt.textContent = c[opt.value] || opt.value
    for (const opt of plowEvery.input.options) opt.textContent = `${opt.value} ${c.min}`
    melt.textContent = c.melt
    dispatch.textContent = c.dispatch
    follow.textContent = c.follow
    rule.textContent = c.rule
    hint.textContent = c.hint
  }
  bus.subscribe(() => paint())
  if (bus.subscribeActivity) bus.subscribeActivity((a) => { activity = a; paint() })
  paint()
}

export { COPY }
