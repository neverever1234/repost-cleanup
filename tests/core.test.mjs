import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import '../extension/core.js'
const RC = globalThis.RepostCleanup
const fixture = name => readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8')
const id = n => '70000000000000000' + String(n).padStart(2, '0')
const NOW = Date.UTC(2026, 11, 25)
const good = () => RC.parseExport(fixture('export-good'), { handle: 'me', now: NOW })

test('video links: exact IDs from TikTok addresses only', () => {
  assert.equal(RC.parseVideoLink('/@a.b/video/7720021613499911437').id, '7720021613499911437')
  assert.equal(RC.parseVideoLink('https://www.tiktok.com/@a/photo/7721816589280054541').kind, 'photo')
  assert.equal(RC.parseVideoLink('https://www.tiktokv.com/share/video/7000000000000000001/').id, id(1))
  for (const bad of ['https://example.com/@a/video/7720021613499911437', 'https://eviltiktok.com/@a/video/7720021613499911437', '/@a', '/@a/video/12x', 'javascript:1'])
    assert.equal(RC.parseVideoLink(bad), null, bad)
})

test('dates: only complete, real dates count', () => {
  for (const bad of ['', null, 1718000000, '2024-02-30 10:00:00', '2024-01-01', '01/02/2024 10:00:00', '2024-01-01 25:00:00', '2024-13-01 10:00:00', '2099-01-01 00:00:00', '2010-01-01 00:00:00'])
    assert.equal(RC.parseDate(bad, NOW), null, String(bad))
  const zoned = RC.parseDate('2024-06-01T12:00:00Z', NOW)
  assert.equal(zoned.earliest, zoned.latest)
  assert.equal(RC.parseDate('2024-06-01 12:00:00 +02:00', NOW).latest, Date.UTC(2024, 5, 1, 10))
  const open = RC.parseDate('2024-06-01 12:00:00', NOW)
  assert.equal(open.latest - open.earliest, 26 * 3600e3)
})

test('export: reads repost dates and leaves unclear ones Unknown', () => {
  const r = good()
  assert.equal(r.ok, true)
  assert.equal(r.known, 4)
  assert.equal(r.ownerChecked, true)
  assert.equal(r.dates.get(id(7)), null, 'empty date')
  assert.equal(r.dates.get(id(8)), null, 'missing date')
  assert.equal(r.dates.get(id(9)), null, 'ambiguous format')
  assert.equal(r.dates.get(id(10)), null, 'two different dates')
  assert.equal(r.dates.has(id(11)), false, 'not a TikTok link')
})

test('export: like and share dates are never used as repost dates', () => {
  assert.equal(good().dates.has(id(5)), false)
  assert.equal(good().dates.has(id(6)), false)
  assert.equal(RC.parseExport(fixture('export-no-reposts'), { handle: 'me' }).reason, 'no-repost-list')
})

test('export: refuses other accounts, undated lists and unreadable files', () => {
  assert.equal(RC.parseExport(fixture('export-other-account'), { handle: 'me' }).reason, 'other-account')
  assert.equal(RC.parseExport(fixture('export-no-dates'), { handle: 'me' }).reason, 'no-dates')
  for (const bad of ['', 'Date: 2024', 'null', '7']) assert.equal(RC.parseExport(bad).reason, 'not-json')
})

test('cutoffs: local midnight, and no impossible or future dates', () => {
  const now = new Date(2026, 11, 25, 18, 30)
  assert.deepEqual(RC.cutoffFromDays(30, now), new Date(2026, 10, 25))
  assert.deepEqual(RC.cutoffFromDays(365, now), new Date(2025, 11, 25))
  assert.deepEqual(RC.cutoffFromInput('2024-06-01', now), new Date(2024, 5, 1))
  for (const bad of ['', '2024-02-30', '2026-12-26', '0202-01-01', 'soon']) assert.equal(RC.cutoffFromInput(bad, now), null, bad)
})

test('older than: exact boundary, near-cutoff and Unknown items are kept', () => {
  const cutoff = new Date(Date.UTC(2024, 5, 1))
  const at = ms => new Map([['x', { earliest: ms, latest: ms }]])
  assert.equal(RC.ageOf('x', at(cutoff.getTime() - 1), cutoff), 'older')
  assert.equal(RC.ageOf('x', at(cutoff.getTime()), cutoff), 'newer')
  const plan = RC.planByAge([1, 2, 3, 4, 7, 10, 12].map(n => ({ id: id(n) })), good().dates, cutoff)
  const ids = list => list.map(i => i.id)
  assert.deepEqual(ids(plan.older), [id(1), id(2)])
  assert.deepEqual(ids(plan.near), [id(3)])
  assert.deepEqual(ids(plan.newer), [id(4)])
  assert.deepEqual(ids(plan.unknown), [id(7), id(10), id(12)])
})

test('manifest: TikTok only, with no extra permissions; code makes no network or storage calls', () => {
  const m = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url)))
  assert.equal(m.manifest_version, 3)
  for (const key of ['permissions', 'host_permissions', 'optional_permissions', 'background', 'externally_connectable']) assert.equal(m[key], undefined, key)
  assert.deepEqual(m.content_scripts.map(c => c.matches), [['https://www.tiktok.com/*']])
  for (const f of m.content_scripts[0].js) {
    const code = readFileSync(new URL('../extension/' + f, import.meta.url), 'utf8')
    assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|document\.cookie|localStorage|sessionStorage|indexedDB|chrome\.|\beval\(/, f)
  }
})
