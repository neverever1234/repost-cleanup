// Draws the icons: a teal tick on charcoal. Run: node tools/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync } from 'node:fs'
const near = (x, y, [ax, ay], [bx, by]) => { const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2))); return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) }
const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]); const o = Buffer.alloc(8 + b.length); o.writeUInt32BE(data.length); b.copy(o, 4); o.writeUInt32BE(crc32(b), 4 + b.length); return o }
for (const n of [16, 48, 128]) {
  const rows = []
  for (let py = 0; py < n; py++) {
    rows.push(0)
    for (let px = 0; px < n; px++) {
      let c = [0, 0, 0, 0]
      for (let k = 0; k < 16; k++) {
        const x = (px + (k % 4 + .5) / 4) / n, y = (py + ((k >> 2) + .5) / 4) / n
        const dx = Math.max(.22 - x, x - .78, 0), dy = Math.max(.22 - y, y - .78, 0)
        if (Math.hypot(dx, dy) > .22) continue
        const tick = Math.min(near(x, y, [.27, .53], [.43, .69]), near(x, y, [.43, .69], [.74, .33])) < .07
        const p = tick ? [30, 227, 207] : [23, 25, 28]
        c = [c[0] + p[0], c[1] + p[1], c[2] + p[2], c[3] + 1]
      }
      rows.push(...(c[3] ? c.slice(0, 3).map(v => Math.round(v / c[3])) : [0, 0, 0]), Math.round(c[3] * 255 / 16))
    }
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(n); head.writeUInt32BE(n, 4); head.set([8, 6, 0, 0, 0], 8)
  writeFileSync(new URL(`../extension/icons/${n}.png`, import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]))
}
