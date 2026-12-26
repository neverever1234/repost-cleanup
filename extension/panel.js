// The panel, the tile checkboxes and the docked progress view.
(() => {
  const RC = globalThis.RepostCleanup
  const { page, plural, formatDate } = RC
  const TABS = [['select', 'Select'], ['age', 'By Age'], ['all', 'Remove All']]
  const EXPORT_PROBLEMS = {
    'not-json': "That isn't a readable JSON file. Request your TikTok data in JSON format, unzip it, and choose the .json file inside.",
    'other-account': 'That export belongs to a different TikTok account.',
    'no-repost-list': 'That export has no repost list. Dates for likes, shares or watch history are not repost dates, so By Age stays off.',
    'no-dates': "That export's repost list has no dates that can be verified, so By Age stays off.",
  }

  const blank = () => ({
    handle: '', view: 'main', tab: 'select', open: true,
    items: new Map(), selected: new Set(),
    scan: 'none', // none | running | end | partial
    scanNote: '', cancelScan: false,
    export: null, exportNote: '', days: '30', customDate: '',
    batch: null, run: null, result: null,
  })
  let S = blank()

  const host = document.createElement('repost-cleanup')
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = '<style></style><section class="panel" aria-label="Repost Cleanup"><div class="body"></div><p class="sr" role="status"></p></section>'
  root.querySelector('style').textContent = RC.panelCss
  const body = root.querySelector('.body')
  const status = root.querySelector('.sr')
  // TikTok has single-key shortcuts (such as L for like). Keys typed here must not reach them.
  const keepKeys = el => ['keydown', 'keyup', 'keypress'].forEach(t => el.addEventListener(t, e => e.stopPropagation()))
  keepKeys(host)

  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
      else if (k in el && typeof v !== 'string') el[k] = v
      else el.setAttribute(k, v === true ? '' : v)
    }
    el.append(...children.flat().filter(c => c != null && c !== false))
    return el
  }
  const button = (key, text, onclick, props = {}) => h('button', { type: 'button', 'data-k': key, onclick, ...props }, text)
  const say = text => { if (status.textContent !== text) status.textContent = text }
  const thumb = item => item.thumb
    ? h('img', { class: 'thumb', src: item.thumb, alt: '', loading: 'lazy' })
    : h('span', { class: 'thumb' })
  const author = item => item.author ? '@' + item.author : item.kind + ' ' + item.id
  const cutoff = () => S.days === 'custom' ? RC.cutoffFromInput(S.customDate) : RC.cutoffFromDays(Number(S.days))
  const others = n => plural(n, 'other loaded repost')

  function render(focusKey) {
    const active = root.activeElement?.dataset.k
    const scroll = root.querySelector('.list, .grid')?.scrollTop ?? 0
    body.replaceChildren(...views[S.view]())
    const box = root.querySelector('.list, .grid')
    if (box && !focusKey) box.scrollTop = scroll
    const key = focusKey ?? active
    if (key) root.querySelector(`[data-k="${key}"]`)?.focus({ preventScroll: true })
  }
  const go = (view, focusKey) => { S.view = view; place(); render(focusKey) }

  const views = { main: mainView, locked: lockedView, review: reviewView, run: runView, done: doneView }

  function lockedView() {
    return [h('h2', {}, 'Repost Cleanup'),
      h('p', { class: 'dim', style: 'margin-top:6px' }, "Sign in to TikTok to use this. It only works when it can confirm the profile is yours.")]
  }

  function mainView() {
    const head = h('div', { class: 'head' },
      h('h2', {}, 'Repost Cleanup'),
      h('span', { class: 'count' }, `${S.selected.size.toLocaleString('en-US')} selected`),
      button('toggle', S.open ? 'Hide' : 'Show', () => { S.open = !S.open; render(); marks() }, { class: 'quiet', 'aria-expanded': String(S.open) }))
    if (!S.open) return [head]
    const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Cleanup mode' }, TABS.map(([id, name]) =>
      button('tab-' + id, name, () => pickTab(id), {
        role: 'tab', id: 'tab-' + id, 'aria-controls': 'view', 'aria-selected': String(S.tab === id), tabIndex: S.tab === id ? 0 : -1, onkeydown: tabKeys,
      })))
    return [head, tabs, h('div', { class: 'stack', role: 'tabpanel', id: 'view', 'aria-labelledby': 'tab-' + S.tab }, { select: selectTab, age: ageTab, all: allTab }[S.tab]())]
  }
  function pickTab(id) {
    if (S.scan === 'running') return
    S.tab = id
    render('tab-' + id)
    marks()
  }
  function tabKeys(e) {
    const i = TABS.findIndex(([id]) => id === S.tab)
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    pickTab(TABS[(to + TABS.length) % TABS.length][0])
  }

  function scanControls() {
    if (S.scan === 'running') return [
      h('p', {}, `Scanning, ${plural(S.items.size)} found so far. Nothing is being changed.`),
      button('scan', 'Stop scan', () => { S.cancelScan = true })]
    return [
      S.scanNote && h('p', { class: 'note warn' }, S.scanNote),
      button('scan', S.scan === 'none' ? 'Scan my Reposts tab' : 'Scan again', startScan)]
  }

  function selectTab() {
    const n = S.selected.size
    return [
      h('p', { class: 'dim' }, 'Tick the videos below that you want to remove from your reposts.'),
      h('div', { class: 'row' },
        button('review', n ? `Review ${n.toLocaleString('en-US')} selected` : 'Review selected', () => review('select', [...S.selected].map(id => S.items.get(id))), { class: 'main', disabled: !n }),
        button('clear', 'Clear selection', () => { S.selected.clear(); changedSelection(); root.querySelector('[data-k="tab-select"]')?.focus() }, { class: 'quiet', disabled: !n }))]
  }

  function ageTab() {
    const at = cutoff()
    const items = [...S.items.values()]
    const dates = S.export?.dates
    const plan = at && RC.planByAge(items, dates, at)
    const option = (value, text) => h('label', {}, h('input', {
      type: 'radio', name: 'days', value, checked: S.days === value, 'data-k': 'days-' + value,
      onchange: () => { S.days = value; render(value === 'custom' ? 'date' : undefined) },
    }), text)
    const today = new Date()
    const max = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, '0'), String(today.getDate()).padStart(2, '0')].join('-')
    const label = item => {
      const date = dates?.get(item.id)
      const age = at ? RC.ageOf(item.id, dates, at) : null
      return h('span', { class: 'when ' + (age === 'older' ? 'hit' : 'dim') },
        !date ? 'Unknown' : date.text.slice(0, 10) + (age === 'near' ? ', too close to call' : ''))
    }
    return [
      h('p', { class: 'dim' }, "TikTok's site doesn't show when you reposted something. This mode needs a TikTok data export that lists your reposts with dates. The file is read on this computer and never uploaded."),
      h('div', { class: 'row' },
        h('label', { class: 'file' }, S.export ? 'Choose a different export' : 'Choose TikTok export (.json)',
          h('input', { type: 'file', accept: '.json,application/json', 'data-k': 'file', onchange: readExport })),
        S.export && h('span', {}, `${plural(S.export.known, 'dated repost')} in this file`)),
      S.exportNote && h('p', { class: 'note warn', 'data-k': 'export-note', tabIndex: -1 }, S.exportNote),
      h('fieldset', { disabled: !S.export }, h('legend', {}, 'Remove reposts older than'),
        option('30', '30 days'), option('90', '90 days'), option('365', '365 days'), option('custom', 'Custom date'),
        S.days === 'custom' && h('input', { type: 'date', 'data-k': 'date', 'aria-label': 'Cutoff date', min: '2016-01-01', max, value: S.customDate, 
          // Half-typed years count as changes too, so wait for a usable date before redrawing.
          onchange: e => { S.customDate = e.target.value; if (cutoff()) render() },
          onblur: e => { if (!cutoff()) setTimeout(render) } })),
      h('p', {}, at ? ['Cutoff: reposted before ', h('strong', {}, formatDate(at))] : 'Choose a cutoff date that has already passed.'),
      S.export && plan && h('p', { class: 'dim' }, `${plan.older.length} older, ${plan.newer.length} newer, ${plan.near.length} too close to call, ${plan.unknown.length} Unknown. Only the older ones can be removed.`),
      items.length > 0 && h('ul', { class: 'list', tabIndex: 0, 'data-k': 'list', 'aria-label': 'Loaded reposts and repost dates' }, items.map(i => h('li', {}, thumb(i), h('span', { class: 'who' }, author(i)), label(i)))),
      S.scan !== 'end' && S.scan !== 'running' && h('p', { class: 'dim' }, 'This covers loaded reposts only. Scan to load the rest.'),
      h('div', { class: 'row' },
        S.scan !== 'running' && button('review', plan?.older.length ? `Review ${plural(plan.older.length, 'older repost')}` : 'Review older reposts', () => review('age', plan.older, plan, at), { class: 'main', disabled: !S.export || !plan?.older.length }),
        scanControls())]
  }

  function allTab() {
    const n = S.items.size
    const complete = S.scan === 'end'
    return [
      h('h3', {}, complete ? `All ${plural(n)} found` : 'Loaded reposts only'),
      h('p', { class: 'dim' }, complete
        ? "The scan reached the end of the list TikTok shows. TikTok may not show reposts of deleted or private videos."
        : `${plural(n)} loaded so far. Scan to the end of the tab to include every repost. Scanning only scrolls the page.`),
      h('div', { class: 'row' },
        S.scan !== 'running' && complete && button('review', `Review all ${plural(n)}`, () => review('all', [...S.items.values()]), { class: 'main', disabled: !n }),
        scanControls(),
        S.scan !== 'running' && !complete && button('review', `Review ${plural(n, 'loaded repost')}`, () => review('all', [...S.items.values()]), { disabled: !n }))]
  }

  async function startScan() {
    if (S.scan === 'running') return
    const mine = S
    Object.assign(S, { scan: 'running', cancelScan: false, scanNote: '' })
    render('scan')
    say('Scan started.')
    const from = window.scrollY
    let shown = -1
    const end = await RC.scan({
      page,
      cancelled: () => mine.cancelScan || S !== mine || page.ownership() !== 'own',
      onTiles: () => { harvest(); if (S === mine && S.items.size !== shown) { shown = S.items.size; render() } },
    })
    if (S !== mine) return
    const unread = page.tiles().some(t => !page.read(t))
    S.scan = end === 'end' && !unread ? 'end' : 'partial'
    S.scanNote = S.scan === 'end' ? '' : {
      cancelled: 'Scan stopped early.',
      blocked: 'TikTok opened a dialog, so the scan stopped.',
      'left-tab': 'The Reposts tab was closed, so the scan stopped.',
      stalled: 'TikTok stopped loading, so the scan is incomplete.',
      end: "Some tiles couldn't be read, so the scan is incomplete.",
    }[end] + ' This is loaded reposts only.'
    window.scrollTo({ top: from, behavior: 'instant' })
    render()
    say(S.scan === 'end' ? `Scan finished. ${plural(S.items.size)} found.` : S.scanNote)
  }

  async function readExport(e) {
    const file = e.target.files[0]
    if (!file) return
    const mine = S
    let result
    try { result = RC.parseExport(await file.text(), { handle: S.handle }) } catch { result = { ok: false, reason: 'not-json' } }
    if (S !== mine) return
    S.export = result.ok ? result : null
    S.exportNote = result.ok ? (result.ownerChecked ? '' : "This file doesn't say which account it belongs to. Make sure it's yours.") : EXPORT_PROBLEMS[result.reason]
    render(S.exportNote ? 'export-note' : 'days-' + S.days)
    say(S.exportNote || `${plural(result.known, 'dated repost')} read.`)
  }

  // Freezes the exact list, so later page changes can't alter what was approved.
  function review(mode, items, plan, at) {
    items = items.filter(Boolean)
    if (!items.length || S.scan === 'running') return
    const complete = S.scan === 'end'
    const keep = []
    if (mode === 'age') {
      if (plan.newer.length) keep.push(`${plural(plan.newer.length)} newer than the cutoff`)
      if (plan.near.length) keep.push(`${plural(plan.near.length)} too close to the cutoff to be sure`)
      if (plan.unknown.length) keep.push(`${plural(plan.unknown.length)} with an Unknown date`)
    } else if (S.items.size > items.length) keep.push(others(S.items.size - items.length))
    if (!complete) keep.push("Any reposts that haven't loaded yet")
    keep.push('The original videos, your own posts, likes, favorites and comments')
    S.batch = { items: Object.freeze([...items]), keep, title: {
      select: `Remove ${plural(items.length, 'selected repost')}?`,
      age: `Remove ${plural(items.length)} from before ${at ? formatDate(at) : ''}?`,
      all: complete ? `Remove all ${plural(items.length)}?` : `Remove ${plural(items.length, 'loaded repost')}?`,
    }[mode], partial: mode !== 'select' && !complete }
    go('review', 'title')
    marks()
    host.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }
  function leaveReview() { S.batch = null; go('main', 'review'); marks() }

  function reviewView() {
    const { items, keep, title, partial } = S.batch
    return [h('div', { class: 'stack', onkeydown: e => { if (e.key === 'Escape') leaveReview() } },
      h('h2', { tabIndex: -1, 'data-k': 'title' }, title),
      partial && h('p', { class: 'note warn' }, 'This is loaded reposts only, not your whole Reposts tab.'),
      h('ul', { class: 'grid', tabIndex: 0, 'data-k': 'grid', 'aria-label': `${plural(items.length)} to remove` }, items.map(i => h('li', { title: i.caption }, thumb(i), h('span', {}, author(i))))),
      h('h3', {}, "What won't be touched"),
      h('ul', { class: 'keep dim' }, keep.map(k => h('li', {}, k))),
      h('p', { class: 'dim' }, 'Reposts are removed one at a time. To undo one, you would have to repost that video yourself. Keep this tab open and in front.'),
      h('div', { class: 'row' },
        button('back', 'Go back', leaveReview),
        button('confirm', `Remove ${plural(items.length)}`, startRun, { class: 'remove' })))]
  }

  function startRun(e) {
    if (!e.isTrusted || S.run || !S.batch) return // only a real click or key press can start removals
    if (page.ownership() !== 'own') { S.batch = null; go('main'); return }
    const mine = S
    S.run = RC.createRun({ items: S.batch.items, handle: S.handle, onChange: () => { if (S === mine) onRun() } })
    go('run', 'stop')
    S.run.start().then(state => {
      for (const item of state.removed) { mine.items.delete(item.id); mine.selected.delete(item.id) }
      Object.assign(mine, { result: state, run: null, batch: null, scan: 'partial', scanNote: '' })
      go('done', 'title')
      say(tally(state).join(', '))
    })
  }
  let lastPhase = ''
  function onRun() {
    const { phase, reason, index, total } = S.run.state
    const newPause = phase === 'paused' && lastPhase !== 'paused'
    lastPhase = phase
    if (S.view === 'run') render(newPause ? 'title' : undefined)
    say(phase === 'paused' ? 'Paused. ' + reason : `${index} of ${total} done`)
  }
  const tally = s => [`${s.removed.length} removed`, `${s.skipped.length} skipped`, `${s.failed.length} failed`]

  function runView() {
    const { run } = S
    const s = run.state
    const paused = s.phase === 'paused'
    return [h('div', { class: 'stack' },
      h('h2', { tabIndex: -1, 'data-k': 'title' }, paused ? 'Paused' : s.phase === 'stopping' ? 'Stopping' : `Removing ${Math.min(s.index + 1, s.total)} of ${s.total}`),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Reposts processed', 'aria-valuemin': '0', 'aria-valuemax': String(s.total), 'aria-valuenow': String(s.index) }, h('i', { style: `width:${s.index / s.total * 100}%` })),
      h('p', { class: 'tally' }, tally(s).map(t => h('span', {}, t))),
      paused && h('p', { class: 'warn' }, s.reason),
      paused && s.current && h('p', { class: 'dim' }, author(s.current)),
      h('div', { class: 'row' },
        button('stop', s.phase === 'stopping' ? 'Stopping' : 'Stop', () => run.stop(), { class: 'main', disabled: s.phase === 'stopping', 'aria-keyshortcuts': 'Alt+Shift+S' }),
        paused && s.canRetry && button('retry', 'Try again', () => run.retry()),
        paused && button('skip', s.canRetry ? 'Skip this one' : 'Continue', () => run.skip())),
      h('p', { class: 'dim' }, s.phase === 'stopping' ? 'Finishing the current check. No more will be removed.' : 'Stop prevents the next removal. Shortcut: Alt+Shift+S'))]
  }

  function doneView() {
    const s = S.result
    const problems = [...s.skipped.map(p => ({ ...p, what: 'Skipped' })), ...s.failed.map(p => ({ ...p, what: 'Failed' }))]
    return [h('div', { class: 'stack' },
      h('h2', { tabIndex: -1, 'data-k': 'title' }, s.left.length ? 'Cleanup stopped' : 'Cleanup finished'),
      h('p', { class: 'tally' }, tally(s).map(t => h('span', {}, t)), s.left.length > 0 && h('span', {}, `${s.left.length} not attempted`)),
      problems.length > 0 && h('ul', { class: 'list', tabIndex: 0, 'data-k': 'list', 'aria-label': 'Skipped and failed reposts' }, problems.map(p => h('li', {}, thumb(p.item),
        h('span', { style: 'flex:1;min-width:0' }, `${p.what}: ${author(p.item)}. ${p.reason}`)))),
      button('close', 'Done', () => { S.result = null; go('main', 'tab-' + S.tab); marks() }, { class: 'main' }))]
  }

  // --- Reading tiles and showing checkboxes ---
  function harvest() {
    let added = false
    for (const tile of page.tiles()) {
      const item = page.read(tile)
      if (!item) continue
      const old = S.items.get(item.id)
      if (!old) { S.items.set(item.id, item); added = true }
      else if (!old.thumb && item.thumb) old.thumb = item.thumb
    }
    return added
  }

  function changedSelection() {
    render()
    marks()
    say(`${S.selected.size} selected`)
  }
  function marks() {
    const show = S.view === 'main' && S.open && S.tab === 'select' && page.ownership() === 'own'
    if (!show) { document.querySelectorAll('repost-cleanup-check').forEach(el => el.remove()); return }
    for (const tile of page.tiles()) {
      const item = page.read(tile)
      let box = tile.querySelector(':scope > repost-cleanup-check')
      if (!item) { box?.remove(); continue }
      if (!box) box = addCheck(tile)
      const input = box.shadowRoot.querySelector('input')
      input.checked = S.selected.has(item.id)
      input.setAttribute('aria-label', `Select repost from ${author(item)}${item.caption ? ': ' + item.caption.slice(0, 80) : ''}`)
    }
  }
  function addCheck(tile) {
    const box = document.createElement('repost-cleanup-check')
    const shadow = box.attachShadow({ mode: 'open' })
    const input = h('input', { type: 'checkbox', onchange: () => {
      const item = page.read(tile) // read again: TikTok can reuse a tile for another video
      if (!item || !S.items.has(item.id)) { input.checked = false; return }
      input.checked ? S.selected.add(item.id) : S.selected.delete(item.id)
      changedSelection()
    } })
    shadow.append(h('style', {}, RC.checkCss), h('label', {}, input))
    keepKeys(box)
    for (const type of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup']) box.addEventListener(type, e => e.stopPropagation())
    if (getComputedStyle(tile).position === 'static') tile.style.position = 'relative'
    tile.append(box)
    return box
  }

  // --- Where the panel sits ---
  function place() {
    // The list can disappear once the last repost is gone; the results must still be readable.
    if (S.view === 'run' || (S.view === 'done' && !(page.tabOpen() && page.list()))) {
      if (host.parentNode !== document.body || !host.hasAttribute('docked')) {
        host.setAttribute('docked', '')
        document.body.append(host)
      }
      dock()
      return
    }
    if (host.hasAttribute('docked')) { host.removeAttribute('docked'); host.removeAttribute('style'); host.remove() }
    const list = page.list()
    if (!page.tabOpen() || !list) { host.remove(); return }
    // Inside the tab, above the videos: it pushes the grid down and covers nothing.
    if (host.nextElementSibling !== list) list.before(host)
  }

  // During cleanup TikTok's viewer fills the window, so the panel floats where no TikTok control is.
  function dock() {
    if (host.matches(':hover')) return // never move a button from under the pointer
    const scope = page.closeButton()?.closest('[role="dialog"]') ?? document
    const controls = [...scope.querySelectorAll('button, a[href], [role="button"], [role="tab"], [role="slider"], input')]
      .filter(el => !el.closest('[data-e2e="user-repost-item"], [data-e2e="user-post-item"]') && el.checkVisibility({ visibilityProperty: true }))
      .map(el => el.getBoundingClientRect())
    const w = host.offsetWidth || 340
    const tall = host.offsetHeight || 190
    const overlap = (x, y) => controls.reduce((sum, r) => sum + Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + tall, r.bottom) - Math.max(y, r.top)), 0)
    const now = host.getBoundingClientRect()
    const inside = now.left >= 0 && now.top >= 0 && now.right <= innerWidth && now.bottom <= innerHeight
    if (host.style.left && inside && overlap(now.left, now.top) === 0) return
    let best = null
    for (let y = innerHeight - tall - 12; y >= 12; y -= 24) {
      for (let x = 12; x <= innerWidth - w - 12; x += 24) {
        const area = overlap(x, y)
        if (!best || area < best.area) best = { x, y, area }
      }
      if (best?.area === 0) break
    }
    if (best) Object.assign(host.style, { left: best.x + 'px', top: best.y + 'px' })
  }

  window.addEventListener('keydown', e => {
    if (S.run && e.altKey && e.shiftKey && e.code === 'KeyS') { e.preventDefault(); e.stopImmediatePropagation(); S.run.stop() }
  }, true)

  function sync() {
    if (S.run) { place(); return }
    const own = page.ownership()
    if (own === 'not-profile' || own === 'other') { host.remove(); document.querySelectorAll('repost-cleanup-check').forEach(el => el.remove()); return }
    const handle = page.pageHandle()
    const switched = handle !== S.handle
    if (switched) { S = blank(); S.handle = handle }
    if (own === 'unclear') { S = blank(); S.handle = handle; S.view = 'locked' } else if (S.view === 'locked') S.view = 'main'
    const wasShown = host.isConnected
    place()
    if (!host.isConnected) return
    if (S.view === 'locked') { if (body.childElementCount !== 2) render(); return }
    const added = S.scan !== 'running' && harvest()
    if (added && S.scan === 'end') { S.scan = 'partial'; S.scanNote = 'More reposts appeared after the scan. This is loaded reposts only.' }
    if (switched || added || !wasShown || !body.childElementCount) { if (S.view === 'main') render(); else if (!wasShown) render() }
    marks()
  }
  setInterval(sync, 500)
  sync()
})()
