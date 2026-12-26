// The real, unchanged extension in real Chrome, on a mock copy of TikTok's Reposts tab.
import { describe, test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { launch, sleep } from './chrome.mjs'
const fixture = name => fileURLToPath(new URL(`fixtures/${name}.json`, import.meta.url))
const id = n => '70000000000000000' + String(n).padStart(2, '0')
let chrome
before(async () => { chrome = await launch({ extension: process.env.EXTENSION_DIR }) })
after(() => chrome?.close())

async function reposts(query = '', options) {
  const p = await chrome.open('https://www.tiktok.com/@me?' + query, options)
  await p.until(`document.querySelector('[data-e2e=repost-tab]')`)
  await p.js(`document.querySelector('[data-e2e=repost-tab]').click()`)
  return p
}
const ready = p => p.until(`document.querySelectorAll('repost-cleanup-check').length`)
const calls = p => p.js('window.calls')
const done = (p, ms = 90000) => p.until(`${p.k('close')} && ${p.P}.innerText`, ms)
const paused = p => p.until(`${p.k('title')}?.innerText === 'Paused' && ${p.P}.innerText`, 40000)
async function removeFirst(p, ...picks) { await ready(p); for (const n of picks) await p.check(n); await p.click('review'); await p.click('confirm') }
async function clean(p) { const c = await calls(p); assert.deepEqual(c.reposted, [], 'never reposts'); assert.deepEqual(c.liked, [], 'never touches likes'); assert.deepEqual(p.problems, []); await p.close(); return c }

// Each test has its own tab, so four can run at once.
describe('extension', { concurrency: 4, timeout: 120000 }, () => {
test('selected only: removes exactly the ticked reposts, with a live count and review', async () => {
  const p = await reposts('n=5')
  await ready(p)
  assert.match(await p.text(), /0 selected/)
  await p.check(1); await p.check(3)
  await p.until(`${p.P}.innerText.includes('2 selected')`)
  assert.deepEqual((await calls(p)).opened, [], 'ticking does not open the video')
  await p.click('review')
  const review = await p.until(`${p.k('confirm')} && ${p.P}.innerText`)
  assert.match(review, /Remove 2 selected reposts\?/); assert.match(review, /3 other loaded reposts/); assert.match(review, /likes/)
  assert.equal(await p.js(`${p.P}.querySelectorAll('.grid img').length`), 2)
  assert.equal((await calls(p)).clicks, 0, 'nothing happens before confirming')
  await p.click('confirm')
  await p.until(`document.querySelector('[data-e2e=browse-close]') && ${p.k('stop')}`)
  const covered = await p.js(`(()=>{const a=document.querySelector('repost-cleanup').getBoundingClientRect();return a.left<0||a.bottom>innerHeight||[...document.querySelectorAll('.v button,.v aside a')].some(e=>{const b=e.getBoundingClientRect();return a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom})})()`)
  assert.equal(covered, false, 'the docked panel covers no TikTok control')
  assert.match(await done(p), /2 removed\s+0 skipped\s+0 failed/)
  assert.deepEqual((await clean(p)).removed, [id(2), id(4)])
})

for (const mode of ['', 'feed-drops', 'no-arrows']) {
  test(`speed: neighbours are removed without leaving the viewer (${mode || 'normal'})`, async () => {
    const p = await reposts('n=6&mode=' + mode)
    await ready(p); await p.click('tab-all'); await p.click('review'); await p.click('confirm')
    const began = Date.now()
    assert.match(await done(p), /6 removed\s+0 skipped\s+0 failed/)
    const seconds = (Date.now() - began) / 1000
    const c = await clean(p)
    assert.deepEqual([...c.removed].sort(), [1, 2, 3, 4, 5, 6].map(id))
    if (mode === 'no-arrows') return assert.equal(c.closed, 6)
    assert.equal(c.closed, 1, 'closes the viewer once, at the end')
    assert.ok(seconds < 24, `took ${seconds} s`)
  })
}

test('stepping past unselected reposts never removes them', async () => {
  const p = await reposts('n=16')
  await removeFirst(p, 0, 2, 7)
  assert.match(await done(p), /3 removed/)
  const c = await clean(p)
  assert.deepEqual(c.removed, [id(1), id(3), id(8)])
  assert.equal(c.closed, 1)
})

test('a button that belongs to another video is never pressed', async () => {
  const p = await reposts('n=2&mode=stale-link')
  await ready(p); await p.inExtension('RepostCleanup.timing.open = 2500')
  await removeFirst(p, 0, 1)
  await paused(p)
  assert.equal((await calls(p)).clicks, 1)
  await p.click('stop'); await done(p); await clean(p)
})

test('the Reposts tab is open and visible again afterwards', async () => {
  const p = await reposts('n=3')
  await removeFirst(p, 0); await done(p)
  await p.until(`(t => t.checkVisibility() && t.getAttribute('aria-selected') === 'true')(document.querySelector('[data-e2e=repost-tab]'))`)
  await p.click('close'); await ready(p)
  await clean(p)
})

test('scan: changes nothing and reports the whole list only at the real end', async () => {
  const p = await reposts('n=20')
  await ready(p); await p.click('tab-all')
  assert.match(await p.text(), /Loaded reposts only/)
  await p.click('scan')
  await p.until(`${p.P}.innerText.includes('All 20 reposts found')`, 40000)
  await p.click('review')
  assert.match(await p.text(), /Remove all 20 reposts\?/)
  const c = await clean(p)
  assert.equal(c.clicks + c.opened.length, 0)
})

test('incomplete scan: says loaded reposts only and never offers all', async () => {
  const p = await reposts('n=20&mode=stuck')
  await ready(p); await p.inExtension('RepostCleanup.timing.stall = 3000'); await p.click('tab-all'); await p.click('scan')
  await p.until(`${p.P}.innerText.includes('scan is incomplete')`, 30000)
  assert.match(await p.text(), /Loaded reposts only/)
  await p.click('review')
  const text = await p.until(`${p.k('confirm')} && ${p.P}.innerText`)
  assert.match(text, /Remove 8 loaded reposts\?/); assert.match(text, /loaded reposts only/); assert.doesNotMatch(text, /Remove all/i)
  await clean(p)
})

test('by age: off without repost dates, then removes only provably older reposts', async () => {
  const p = await reposts('n=12')
  await ready(p); await p.click('tab-age')
  assert.equal(await p.js(`${p.k('review')}.disabled && ${p.P}.querySelector('fieldset').disabled`), true)
  assert.match(await p.text(), /Unknown/)
  await p.upload(fixture('export-no-reposts'))
  await p.until(`${p.P}.innerText.includes('no repost list')`)
  assert.equal(await p.js(`${p.k('review')}.disabled`), true)
  await p.upload(fixture('export-other-account'))
  await p.until(`${p.P}.innerText.includes('different TikTok account')`)
  await p.upload(fixture('export-good'))
  await p.until(`${p.P}.innerText.includes('4 dated reposts')`)
  await p.click('days-custom')
  await p.js(`(()=>{const d=${p.k('date')};d.value='2024-06-01';d.dispatchEvent(new Event('change'))})()`)
  await p.until(`${p.P}.innerText.includes('before Jun 1, 2024')`)
  await p.click('scan'); await p.until(`${p.P}.innerText.includes('12 reposts found') || !${p.P}.innerText.includes('Scanning')`, 30000)
  await p.click('review')
  const text = await p.until(`${p.k('confirm')} && ${p.P}.innerText`)
  assert.match(text, /Remove 2 reposts from before Jun 1, 2024\?/); assert.match(text, /1 repost newer/); assert.match(text, /1 repost too close/); assert.match(text, /8 reposts with an Unknown date/)
  await p.click('confirm'); await done(p)
  assert.deepEqual((await clean(p)).removed, [id(1), id(2)])
})

test('results stay visible after the very last repost is removed', async () => {
  const p = await reposts('n=1')
  await removeFirst(p, 0)
  assert.match(await done(p), /1 removed/)
  await p.until(`document.querySelector('#content').textContent === 'No reposts yet'`)
  await sleep(1500)
  assert.match(await p.text(), /Cleanup finished/)
  await p.click('close')
  await clean(p)
})

test('canceled review: Escape goes back and removes nothing', async () => {
  const p = await reposts('n=3')
  await ready(p); await p.check(0); await p.click('review')
  await p.until(p.k('confirm')); await p.press('Escape')
  await p.until(`${p.k('tab-select')} && ${p.P}.innerText.includes('1 selected')`)
  assert.equal((await clean(p)).clicks, 0)
})

test('stop: the current one finishes, the next one never starts', async () => {
  const p = await reposts('n=4')
  await removeFirst(p, 0, 1, 2)
  await p.until('window.calls.clicks === 1', 20000)
  await p.press('S', 1 | 8, 'KeyS')
  const text = await done(p)
  assert.match(text, /Cleanup stopped/); assert.match(text, /1 removed/); assert.match(text, /2 not attempted/)
  await sleep(1500)
  assert.equal((await clean(p)).clicks, 1)
})

for (const [mode, words] of [['renamed', /isn't the one this extension knows/], ['says-repost', /says "Repost"/], ['missing', /isn't on this page/], ['wrong-video', /different video/]]) {
  test(`changed page (${mode}): pauses without clicking`, async () => {
    const p = await reposts('n=2&mode=' + mode)
    await removeFirst(p, 0, 1)
    assert.match(await paused(p), words)
    await sleep(1500)
    assert.equal((await calls(p)).opened.length, 1, 'does not retry by itself')
    await p.click('stop')
    assert.match(await done(p), /0 removed/)
    assert.equal((await clean(p)).clicks, 0)
  })
}

for (const [mode, words] of [['refuse', /refused/], ['silent-revert', /refused/], ['toast-then-revert', /refused/], ['fake-comment', /didn't confirm/]]) {
  test(`unverified removal (${mode}): counted as failed, not removed`, async () => {
    const p = await reposts('n=2&mode=' + mode)
    await ready(p); await p.inExtension('RepostCleanup.timing.confirm = 7000')
    await removeFirst(p, 0, 1)
    assert.match(await paused(p), words)
    assert.equal(await p.js(`!!${p.k('retry')}`), false, 'no second click on the same video')
    await p.click('stop')
    const text = await done(p)
    assert.match(text, /0 removed\s+0 skipped\s+1 failed\s+1 not attempted/)
    assert.equal((await clean(p)).clicks, 1)
  })
}

test('login dialog mid-run: pauses, then continues once it is closed', async () => {
  const p = await reposts('n=2&mode=login')
  await removeFirst(p, 0, 1)
  assert.match(await paused(p), /opened a dialog/)
  assert.equal((await calls(p)).clicks, 1)
  await p.js(`document.querySelector('#x').click()`)
  await p.click('retry')
  assert.match(await done(p), /2 removed/)
  await clean(p)
})

test('a repost that is already gone is skipped, not failed', async () => {
  const p = await reposts('n=3')
  await ready(p); await p.check(0); await p.click('review'); await p.until(p.k('confirm'))
  await p.js('reposts.shift(); 0'); await p.js(`document.querySelector('[data-e2e=videos-tab]').click(); document.querySelector('[data-e2e=repost-tab]').click()`)
  await p.click('confirm')
  assert.match(await done(p), /0 removed\s+1 skipped/)
  assert.equal((await clean(p)).clicks, 0)
})

test('other profiles and signed-out pages cannot be cleaned', async () => {
  const other = await reposts('nav=/@somebody')
  await sleep(1500)
  assert.equal(await other.js(`!!document.querySelector('repost-cleanup, repost-cleanup-check')`), false)
  await clean(other)
  const out = await reposts('nav=/@')
  await out.until(`${out.P}?.innerText.includes('Sign in to TikTok')`)
  assert.equal(await out.js(`${out.P}.querySelectorAll('button').length + document.querySelectorAll('repost-cleanup-check').length`), 0)
  await clean(out)
})

test('keyboard: full flow without a mouse, and TikTok shortcuts stay quiet', async () => {
  const p = await reposts('n=2')
  await ready(p)
  await p.js(`document.querySelector('repost-cleanup-check').shadowRoot.querySelector('input').focus()`)
  await p.press(' ', 0, 'Space'); await p.press('l', 0, 'KeyL')
  await p.until(`${p.P}.innerText.includes('1 selected')`)
  const focused = `document.querySelector('repost-cleanup').shadowRoot.activeElement?.dataset.k`
  await p.js(`${p.k('tab-select')}.focus()`)
  await p.press('ArrowRight'); assert.equal(await p.js(focused), 'tab-age')
  await p.press('End'); assert.equal(await p.js(focused), 'tab-all')
  await p.press('ArrowRight'); assert.equal(await p.js(focused), 'tab-select')
  await p.press('Tab'); assert.equal(await p.js(focused), 'review')
  await p.press('Enter'); await p.until(`${focused} === 'title'`)
  for (const key of ['grid', 'back', 'confirm']) { await p.press('Tab'); assert.equal(await p.js(focused), key) }
  await p.press('Enter'); await p.until(`${focused} === 'stop'`)
  assert.match(await done(p), /1 removed/)
  await clean(p)
})

test('a script on the page cannot press the final button', async () => {
  const p = await reposts('n=2')
  await ready(p); await p.check(0); await p.click('review'); await p.until(p.k('confirm'))
  await p.js(`${p.k('confirm')}.click()`); await sleep(1000)
  assert.equal(await p.js(`!!${p.k('confirm')}`), true)
  assert.equal((await clean(p)).opened.length, 0)
})

test('look: red only on the final button, reduced motion respected, nothing covered', async () => {
  const p = await reposts('n=8', { reducedMotion: true })
  await ready(p)
  const reds = () => p.js(`[...${p.P}.querySelectorAll('*')].filter(e=>{const [r,g,b]=getComputedStyle(e).backgroundColor.match(/\\d+/g).map(Number);return r>150&&g<90&&b<100}).map(e=>e.dataset.k)`)
  assert.deepEqual(await reds(), [])
  assert.equal(await p.js(`getComputedStyle(${p.k('toggle')}).transitionDuration`), '0s')
  assert.equal(await p.js(`(()=>{const a=document.querySelector('repost-cleanup').getBoundingClientRect();return a.top>=document.querySelector('.tabrow').getBoundingClientRect().bottom&&a.bottom<=document.querySelector('#user-repost-item-list').getBoundingClientRect().top})()`), true)
  await p.check(0); await p.click('review'); await p.until(p.k('confirm'))
  assert.deepEqual(await reds(), ['confirm'])
  await clean(p)
})
})
