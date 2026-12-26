// Starts a throwaway Chrome that sends www.tiktok.com to the mock page. Nothing reaches the real site.
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
export const sleep = ms => new Promise(r => setTimeout(r, ms))
const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

export async function launch({ extension = fileURLToPath(new URL('../extension', import.meta.url)), live = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'repost-cleanup-'))
  let server
  const args = ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--disable-breakpad', '--disable-crash-reporter', '--no-default-browser-check', '--window-size=1280,900', '--user-data-dir=' + join(dir, 'profile')]
  if (!live) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=www.tiktok.com', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem')], { stdio: 'ignore' })
    const html = readFileSync(new URL('mock-tiktok.html', import.meta.url))
    server = createServer({ key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) }, (q, r) => { r.setHeader('content-type', 'text/html'); r.end(html) })
    await new Promise(r => server.listen(0, '127.0.0.1', r))
    args.push('--ignore-certificate-errors', `--host-resolver-rules=MAP www.tiktok.com:443 127.0.0.1:${server.address().port}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1`)
  }
  const child = spawn(CHROME, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] })
  const [, , log, toChrome, fromChrome] = child.stdio
  const listeners = new Set()
  const replies = new Map()
  let gone = false
  let lastLog = ''
  let nextId = 1
  log.setEncoding('utf8').on('data', text => { lastLog = (lastLog + text).slice(-1500) })
  toChrome.on('error', () => {}) // a closed pipe is reported by the exit handler
  child.on('exit', code => {
    gone = true
    for (const reply of replies.values()) reply({ error: { message: `Chrome exited (${code}). ${lastLog}` } })
  })
  ;(async () => {
    let rest = ''
    for await (const part of fromChrome.setEncoding('utf8')) {
      const messages = (rest + part).split('\0')
      rest = messages.pop()
      for (const message of messages.map(m => JSON.parse(m))) message.id ? replies.get(message.id)?.(message) : listeners.forEach(tell => tell(message))
    }
  })().catch(() => {})
  async function send(method, params = {}, sessionId, limit = 60000) {
    if (gone) throw Error('Chrome is not running. ' + lastLog)
    const id = nextId++
    let timer
    const answer = new Promise(done => { replies.set(id, done); timer = setTimeout(done, limit, { error: { message: `no answer after ${limit} ms` } }) })
    toChrome.write(JSON.stringify({ id, method, params, sessionId }) + '\0')
    const { result, error } = await answer
    clearTimeout(timer)
    replies.delete(id)
    if (error) throw Error(`${method}: ${error.message}`)
    return result
  }
  async function close() {
    if (!gone) { const exited = new Promise(r => child.once('exit', r)); child.kill(); await exited }
    // Chrome's crash reporter can outlive it and hold these pipes open, which would keep Node running.
    for (const pipe of child.stdio) pipe?.destroy()
    server?.close(); server?.closeAllConnections()
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  let extensionId
  try { extensionId = (await send('Extensions.loadUnpacked', { path: extension }, undefined, 20000)).id } catch (e) { await close(); throw e }

  async function open(url, { reducedMotion = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const cdp = (method, params) => send(method, params, sessionId)
    const problems = []
    let world
    listeners.add(m => {
      if (m.sessionId !== sessionId) return
      if (m.method === 'Runtime.executionContextCreated' && m.params.context.origin === 'chrome-extension://' + extensionId) world = m.params.context.id
      if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    })
    await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
    if (reducedMotion) await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await cdp('Page.navigate', { url })
    const run = async (expression, contextId) => {
      const r = await cdp('Runtime.evaluate', { expression, contextId, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    }
    const js = e => run(e)
    const until = async (e, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await js(e).catch(() => null); if (v) return v; if (Date.now() > end) throw Error(`Timed out waiting for ${e}\nPanel: ${await js(P + '?.innerText').catch(() => '')}`); await sleep(60) } }
    const P = `document.querySelector('repost-cleanup')?.shadowRoot.querySelector('.panel')`
    const clickAt = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }) }
    const clickOn = async expr => { const b = await js(`(()=>{const e=${expr};if(!e)return;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); if (!b) throw Error('Nothing to click: ' + expr); await clickAt(...b) }
    return {
      cdp, js, until, problems, clickOn, P,
      inExtension: e => run(e, world),
      k: key => `${P}?.querySelector('[data-k="${key}"]')`,
      text: () => js(P + '.innerText'),
      async click(key) { await until(`${this.k(key)} && !${this.k(key)}.disabled`); await clickOn(this.k(key)) },
      check: n => clickOn(`document.querySelectorAll('repost-cleanup-check')[${n}].shadowRoot.querySelector('input')`),
      async press(key, modifiers = 0, code = key) { const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : key.length === 1 && !modifiers ? key : undefined; const v = { Enter: 13, ' ': 32, Escape: 27, Tab: 9, ArrowRight: 39, ArrowLeft: 37, End: 35 }[key] ?? key.toUpperCase().charCodeAt(0); await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, text, windowsVirtualKeyCode: v }); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers, windowsVirtualKeyCode: v }) },
      async upload(file) { const { result } = await cdp('Runtime.evaluate', { expression: this.k('file') }); await cdp('DOM.setFileInputFiles', { files: [file], objectId: result.objectId }) },
      async shot(path) { const { writeFileSync } = await import('node:fs'); writeFileSync(path, Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64')) },
      close: () => send('Target.closeTarget', { targetId }),
    }
  }
  return { open, close }
}
