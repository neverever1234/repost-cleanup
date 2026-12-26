// Scanning (read-only) and the one-at-a-time removal loop.
(() => {
  const RC = (globalThis.RepostCleanup ??= {})
  // "Repost removed" appears only after TikTok's server accepts; "hold" makes sure the button stays changed.
  const timing = { poll: 80, step: 700, quiet: 8000, stall: 30000, open: 12000, label: 4500, hold: 500, confirm: 20000, between: 500 }
  const MAX_STEPS = 5 // farther away than this, reopen from the tab instead of paging through videos
  RC.timing = timing
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  async function until(check, ms) {
    const end = Date.now() + ms
    for (;;) {
      const value = check()
      if (value) return value
      if (Date.now() > end) return null
      await sleep(timing.poll)
    }
  }

  // Scrolls until `done()` is true, the end is reached, or loading stalls.
  async function loadMore({ page, cancelled, onTiles = () => {}, done = () => false }) {
    let count = -1
    let changed = Date.now()
    for (;;) {
      if (cancelled()) return 'cancelled'
      if (page.blockingDialog()) return 'blocked'
      if (!page.tabOpen()) return 'left-tab'
      const tiles = page.tiles()
      onTiles(tiles)
      if (done()) return 'found'
      if (tiles.length !== count || document.hidden) { count = tiles.length; changed = Date.now() }
      const still = Date.now() - changed
      if (still > timing.quiet && !page.loading() && page.list()) return 'end'
      if (still > timing.stall) return 'stalled'
      page.scrollToEnd()
      await sleep(timing.step)
    }
  }
  RC.scan = options => loadMore(options)

  class Pause extends Error {
    constructor(reason, clicked = false) { super(reason); this.clicked = clicked }
  }

  const REASONS = {
    account: "TikTok no longer shows this as your own profile.",
    dialog: 'TikTok opened a dialog. Close it or finish it yourself, then continue.',
    tab: "The Reposts tab didn't open.",
    load: 'TikTok stopped loading reposts.',
    open: "The video didn't open in TikTok's viewer.",
    moved: 'The page moved to a different video.',
    repost: 'TikTok\'s button says "Repost", not "Remove repost", so nothing was clicked.',
    missing: "TikTok's repost button isn't on this page.",
    changed: "TikTok's repost button isn't the one this extension knows. TikTok must be set to English.",
    refused: 'TikTok refused the removal.',
    unconfirmed: "TikTok didn't confirm the removal. Check this video yourself.",
    close: "The video viewer didn't close.",
  }

  // state.phase: running | paused | stopping | done
  function createRun({ items, handle, page = RC.page, onChange = () => {} }) {
    const state = { phase: 'running', total: items.length, index: 0, current: null, reason: '', canRetry: false, removed: [], skipped: [], failed: [], left: [] }
    let stopped = false
    let resume = null
    let order = [] // video IDs in the order of the Reposts tab
    const change = patch => { Object.assign(state, patch); onChange(state) }

    function guard() {
      if (page.signedInHandle()?.toLowerCase() !== handle.toLowerCase()) throw new Pause(REASONS.account)
      if (page.blockingDialog()) throw new Pause(REASONS.dialog)
    }

    async function leaveViewer() {
      if (page.closeButton()) {
        page.closeViewer()
        if (!await until(() => !page.closeButton(), timing.open)) throw new Pause(REASONS.close)
      }
      if (!await until(() => page.pageHandle()?.toLowerCase() === handle.toLowerCase(), timing.open)) throw new Pause(REASONS.account)
    }

    function learnOrder() {
      const known = new Set(order)
      for (const tile of page.tiles()) {
        const id = page.read(tile)?.id
        if (id && !known.has(id)) order.push(id)
      }
    }

    // Moves to a nearby video without closing the viewer. False means "open it from the tab instead".
    async function stepTo(item) {
      learnOrder()
      const want = order.indexOf(item.id)
      let direction = 0
      for (let i = 0; i <= MAX_STEPS; i++) {
        const from = page.viewerId()
        if (from === item.id) return true
        const at = order.indexOf(from)
        if (stopped || at < 0 || want < 0 || Math.abs(want - at) > MAX_STEPS) return false
        const next = Math.sign(want - at)
        if (direction && next !== direction) return false // went past it: no longer in the list
        direction = next
        guard()
        if (!page.step(direction)) return false
        if (!await until(() => page.viewerId() && page.viewerId() !== from, timing.label)) return false
      }
      return page.viewerId() === item.id
    }

    async function openFromTab(item) {
      await leaveViewer()
      guard()
      // Closing the viewer puts TikTok back on its Videos tab.
      if (!await until(() => page.openTab() && page.tabOpen() && page.tiles().length, timing.open)) {
        guard()
        throw new Pause(REASONS.tab)
      }
      const found = await loadMore({ page, cancelled: () => stopped, done: () => page.findTile(item.id) })
      learnOrder()
      if (found === 'cancelled') return 'stopped'
      if (found === 'end') return 'gone'
      if (found !== 'found') { guard(); throw new Pause(found === 'left-tab' ? REASONS.tab : REASONS.load) }

      const tile = page.findTile(item.id)
      tile?.scrollIntoView({ block: 'center', behavior: 'instant' })
      await sleep(timing.poll)
      if (stopped) return 'stopped'
      if (!tile || !page.openTile(tile)) throw new Pause(REASONS.open)
      if (!await until(() => page.viewerId(), timing.open)) { guard(); throw new Pause(REASONS.open) }
      return 'open'
    }

    // Returns 'removed', 'gone' or 'stopped'. Anything unexpected throws Pause.
    async function removeOne(item) {
      guard()
      if (!await stepTo(item)) {
        const opened = stopped ? 'stopped' : await openFromTab(item)
        if (opened !== 'open') return opened
      }
      if (page.viewerId() !== item.id) throw new Pause(REASONS.moved)
      // The label can settle a moment after the video appears.
      await until(() => stopped || page.controlState() === 'remove', timing.label)
      if (stopped) return 'stopped'
      guard()
      if (page.viewerId() !== item.id) throw new Pause(REASONS.moved)
      const control = page.controlState()
      if (control !== 'remove') throw new Pause(REASONS[control])

      const messages = page.watchMessages()
      try {
        if (stopped) return 'stopped'
        if (!page.clickRemove(item.id)) throw new Pause(REASONS.changed)
        let flipped = false
        let confirmedAt = 0
        const result = await until(() => {
          if (page.viewerId() !== item.id || page.blockingDialog()) return 'unconfirmed'
          if (messages.seen.error) return 'refused'
          const control = page.controlState()
          if (control === 'repost') flipped = true
          else if (flipped) return 'refused' // TikTok flipped the button back
          if (!flipped || !messages.seen.removed) return null
          confirmedAt ||= Date.now()
          return Date.now() - confirmedAt > timing.hold ? 'removed' : null
        }, timing.confirm)
        if (result !== 'removed') throw new Pause(REASONS[result ?? 'unconfirmed'], true)
        return 'removed'
      } finally { messages.stop() }
    }

    async function start() {
      onChange(state)
      while (state.index < items.length && !stopped) {
        const item = items[state.index]
        change({ phase: 'running', current: item, reason: '' })
        let next = true
        try {
          const result = await removeOne(item)
          if (result === 'stopped') break
          if (result === 'removed') state.removed.push(item)
          else state.skipped.push({ item, reason: 'No longer in your Reposts tab.' })
        } catch (error) {
          const clicked = error instanceof Pause && error.clicked
          const reason = error instanceof Pause ? error.message : 'Something on the page changed unexpectedly.'
          // After a click there is no second try: the outcome is recorded as failed.
          if (clicked) state.failed.push({ item, reason })
          const choice = stopped ? 'stop' : await new Promise(resolve => { resume = resolve; change({ phase: 'paused', reason, canRetry: !clicked }) })
          resume = null
          if (choice === 'stop') { if (clicked) state.index++; break }
          if (choice === 'retry' && !clicked) next = false
          else if (!clicked) state.skipped.push({ item, reason })
        }
        if (next) change({ index: state.index + 1 })
        if (state.index < items.length && !stopped) await sleep(timing.between)
      }
      state.left = items.slice(state.index)
      try { await leaveViewer(); page.openTab() } catch {} // the results matter more than tidying up
      change({ phase: 'done', current: null, reason: '' })
      return state
    }

    return {
      state,
      start,
      stop() {
        if (state.phase === 'done') return
        stopped = true
        if (resume) resume('stop')
        else change({ phase: 'stopping' })
      },
      retry: () => resume?.('retry'),
      skip: () => resume?.('next'),
    }
  }
  RC.createRun = createRun
})()
