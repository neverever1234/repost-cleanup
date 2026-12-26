// Everything that touches TikTok's own page. Markers were read from www.tiktok.com on 2026-12-25.
(() => {
  const RC = (globalThis.RepostCleanup ??= {})
  const REPOST_LABEL = 'Repost'
  const REMOVE_LABEL = 'Remove repost'
  const REMOVED_TOAST = 'Repost removed'
  const mark = name => `[data-e2e="${name}"]`
  const one = selector => { const all = document.querySelectorAll(selector); return all.length === 1 ? all[0] : null }
  const visible = el => !!el && el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0

  const page = {
    pageHandle: () => decodeURIComponent(location.pathname).match(/^\/@([^/]+)\/?$/)?.[1] ?? null,

    // The sidebar's Profile link holds the signed-in handle. Signed out, it is just "/@".
    signedInHandle() {
      const href = one(mark('nav-profile'))?.closest('a')?.getAttribute('href')
      return href == null ? null : decodeURIComponent(href).match(/^(?:https:\/\/www\.tiktok\.com)?\/@([^/?]*)/)?.[1] ?? null
    },
    ownership() {
      const shown = page.pageHandle()
      const mine = page.signedInHandle()
      if (!shown) return 'not-profile'
      if (!mine) return 'unclear'
      return shown.toLowerCase() === mine.toLowerCase() ? 'own' : 'other'
    },

    tab: () => one(mark('repost-tab')),
    tabOpen: () => page.tab()?.getAttribute('aria-selected') === 'true',
    // TikTok hides this tab after a video closes. Clicking it anyway opens it and brings it back.
    openTab() {
      const tab = page.tab()
      if (!tab) return false
      if (!page.tabOpen()) tab.click()
      return true
    },
    list: () => one(mark('user-repost-item-list')),
    tiles: () => [...(page.list()?.querySelectorAll(mark('user-repost-item')) ?? [])],
    // TikTok puts a spinner right after the list while more reposts are loading.
    loading: () => !!page.list()?.nextElementSibling,

    read(tile) {
      const links = new Set([...tile.querySelectorAll('a[href]')].map(a => a.href).filter(h => RC.parseVideoLink(h)))
      if (links.size !== 1) return null
      const [url] = links
      const img = tile.querySelector('a[href] img')
      return { ...RC.parseVideoLink(url), url, thumb: img?.currentSrc || img?.src || '', caption: img?.alt ?? '' }
    },
    findTile: id => page.tiles().find(t => page.read(t)?.id === id) ?? null,
    openTile(tile) {
      const target = tile.querySelector('a[href] img') // the outer tile ignores clicks
      if (!target) return false
      target.click()
      return true
    },

    // The address and the link inside the viewer must agree, so its buttons belong to this video.
    viewerId() {
      const id = page.closeButton() && RC.parseVideoLink(location.href)?.id
      const link = one(mark('browse-video-link'))?.textContent.trim()
      return id && link && RC.parseVideoLink(link)?.id === id ? id : null
    },
    // TikTok's own next and previous arrows, which follow the order of the Reposts tab.
    step(direction) {
      const arrow = one(mark(direction > 0 ? 'arrow-right' : 'arrow-left'))
      if (!visible(arrow) || arrow.disabled) return false
      arrow.click()
      return true
    },
    closeButton: () => one(mark('browse-close')),
    closeViewer() { page.closeButton()?.click() },

    // remove | repost | missing | changed. Only "remove" may ever be clicked.
    controlState() {
      const all = document.querySelectorAll(mark('video-share-repost'))
      if (!all.length) return 'missing'
      if (all.length > 1 || !visible(all[0])) return 'changed'
      const label = all[0].getAttribute('aria-label')?.trim()
      return label === REMOVE_LABEL ? 'remove' : label === REPOST_LABEL ? 'repost' : 'changed'
    },
    // Checks the video and the label again in the same step as the click.
    clickRemove(id) {
      if (page.viewerId() !== id || page.controlState() !== 'remove' || page.blockingDialog()) return false
      one(mark('video-share-repost')).click()
      return true
    },

    // Any dialog other than the video viewer: login, verification, confirmation, errors.
    blockingDialog: () => [...document.querySelectorAll('[role="dialog"], [aria-modal="true"], dialog[open]')]
      .some(d => visible(d) && !d.querySelector(mark('browse-close'))),

    // Watches for TikTok's own messages that appear after this call.
    watchMessages() {
      const seen = { removed: false, error: false }
      const check = node => {
        const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node
        if (!el || el.closest(`[data-e2e^="comment"], [data-e2e^="search-comment"], ${mark('browse-video-desc')}, repost-cleanup`)) return
        const text = el.textContent.trim()
        if (text === REMOVED_TOAST) seen.removed = true
        else if (/^Sorry, something wrong with the server/.test(text)) seen.error = true
      }
      const observer = new MutationObserver(records => {
        for (const r of records) r.type === 'characterData' ? check(r.target) : r.addedNodes.forEach(check)
      })
      observer.observe(document.body, { childList: true, subtree: true, characterData: true })
      return { seen, stop: () => observer.disconnect() }
    },

    scrollToEnd: () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }),
  }
  RC.page = page
})()
