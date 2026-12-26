// Pure logic: no page access, so it can be tested in Node.
(() => {
  const RC = (globalThis.RepostCleanup ??= {})
  const HOUR = 3600e3

  // "/@name/video/123" or an export link such as "https://www.tiktokv.com/share/video/123/".
  function parseVideoLink(link) {
    let url
    try { url = new URL(link, 'https://www.tiktok.com') } catch { return null }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    if (!/(^|\.)(tiktok|tiktokv)\.com$/.test(url.hostname)) return null
    const m = url.pathname.match(/\/(video|photo)\/(\d{8,25})\/?$/)
    if (!m) return null
    return { id: m[2], kind: m[1], author: url.pathname.match(/^\/@([^/]+)\//)?.[1] ?? '' }
  }

  // Returns the earliest and latest moment the text could mean, or null if it isn't a clear date.
  // An export date without a time zone could be up to 14 hours early or 12 hours late.
  function parseDate(text, now = Date.now()) {
    if (typeof text !== 'string') return null
    const m = text.trim().match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)(?:\.\d+)?\s*(Z|UTC|[+-]\d\d:?\d\d)?$/)
    if (!m) return null
    const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number)
    const utc = Date.UTC(y, mo - 1, d, h, mi, s)
    const back = new Date(utc)
    if (back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d || h > 23 || mi > 59 || s > 59) return null
    let earliest = utc - 14 * HOUR
    let latest = utc + 12 * HOUR
    if (m[7]) {
      const o = m[7].match(/([+-])(\d\d):?(\d\d)/)
      const offset = o ? (o[1] === '-' ? -1 : 1) * (Number(o[2]) * 60 + Number(o[3])) * 60e3 : 0
      earliest = latest = utc - offset
    }
    if (y < 2016 || earliest > now) return null
    return { earliest, latest, text: text.trim() }
  }

  const isObject = v => v !== null && typeof v === 'object'

  // Reads only lists that the export itself names as reposts. Likes, shares, favorites and
  // watch history also carry dates, but those are not repost dates.
  function parseExport(text, { handle = '', now = Date.now() } = {}) {
    let data
    try { data = JSON.parse(text) } catch { return { ok: false, reason: 'not-json' } }
    if (!isObject(data)) return { ok: false, reason: 'not-json' }

    const owners = new Set()
    const rows = []
    let sections = 0
    const stack = [{ value: data, path: [] }]
    while (stack.length) {
      const { value, path } = stack.pop()
      if (Array.isArray(value)) {
        if (path.some(k => /repost/i.test(k)) && !path.some(k => /setting|comment/i.test(k))) {
          sections++
          rows.push(...value.filter(isObject))
        }
        continue
      }
      for (const [key, child] of Object.entries(value)) {
        if (/^user_?name$/i.test(key) && typeof child === 'string' && path.some(k => /profile/i.test(k))) {
          owners.add(child.trim().replace(/^@/, '').toLowerCase())
        }
        if (isObject(child)) stack.push({ value: child, path: [...path, key] })
      }
    }
    if (owners.size && handle && !owners.has(handle.toLowerCase())) return { ok: false, reason: 'other-account' }
    if (!sections) return { ok: false, reason: 'no-repost-list' }

    const dates = new Map() // id -> date, or null when unclear
    let unreadable = 0
    for (const row of rows) {
      const links = new Set(Object.values(row).map(v => typeof v === 'string' && /^https?:/i.test(v.trim()) ? parseVideoLink(v.trim())?.id : null).filter(Boolean))
      if (links.size !== 1) { unreadable++; continue }
      const [id] = links
      const dateFields = Object.entries(row).filter(([k]) => /^(date|repost[ _]?(date|time))$/i.test(k))
      const date = dateFields.length === 1 ? parseDate(dateFields[0][1], now) : null
      if (!date) { dates.set(id, null); continue }
      if (!dates.has(id)) dates.set(id, date)
      else if (dates.get(id)?.text !== date.text) dates.set(id, null) // two different dates: unclear
    }
    const known = [...dates.values()].filter(Boolean).length
    if (!known) return { ok: false, reason: 'no-dates' }
    return { ok: true, dates, known, unreadable, ownerChecked: owners.size > 0 }
  }

  // The cutoff is always local midnight at the start of a day: "before Nov 25".
  function cutoffFromDays(days, now = new Date()) {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
  }
  function cutoffFromInput(value, now = new Date()) {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(value ?? '')
    if (!m) return null
    const [y, mo, d] = m.slice(1).map(Number)
    const date = new Date(y, mo - 1, d)
    if (date.getMonth() !== mo - 1 || date.getDate() !== d || y < 2016 || date > now) return null
    return date
  }

  // older | newer | near (time zone could put it on either side) | unknown
  function ageOf(id, dates, cutoff) {
    const date = dates?.get(id)
    if (!date) return 'unknown'
    if (date.latest < cutoff.getTime()) return 'older'
    if (date.earliest >= cutoff.getTime()) return 'newer'
    return 'near'
  }

  function planByAge(items, dates, cutoff) {
    const plan = { older: [], newer: [], near: [], unknown: [] }
    for (const item of items) plan[ageOf(item.id, dates, cutoff)].push(item)
    return plan
  }

  const plural = (n, word = 'repost') => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`
  const formatDate = d => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

  Object.assign(RC, { parseVideoLink, parseDate, parseExport, cutoffFromDays, cutoffFromInput, ageOf, planByAge, plural, formatDate })
})()
