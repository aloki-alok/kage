import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { factsOf } from '../file-facts.ts'

const png = (w: number, h: number) => { const b = Buffer.alloc(40); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }

function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'kage-facts-')), files = join(dir, 'files'), thread = join(files, 'C0TEST1_1.1')
  mkdirSync(thread, { recursive: true })
  mkdirSync(join(files, 'shots'))
  writeFileSync(join(files, 'shots', 'tall.png'), png(1200, 6000))
  writeFileSync(join(thread, 'F0TEST1-report.pdf'), '%PDF-1.7 fake report body')
  writeFileSync(join(dir, 'secret.png'), png(10, 10))
  symlinkSync(join(dir, 'secret.png'), join(thread, 'F0TEST2-link.png'))
  return files
}

test('each saved file on a page gets its size, and a picture its width and height', () => {
  const files = folder()
  assert.deepEqual(factsOf(files, ['shots/tall.png', 'C0TEST1_1.1/F0TEST1-report.pdf']), {
    'shots/tall.png': { size: 40, width: 1200, height: 6000 },
    'C0TEST1_1.1/F0TEST1-report.pdf': { size: 25 },
  })
})

test('a missing file, a path out of the folder, or a link out of it gets no facts', () => {
  const files = folder()
  assert.deepEqual(factsOf(files, ['C0TEST1_1.1/F0TEST9-gone.png', '../secret.png', 'C0TEST1_1.1/F0TEST2-link.png']), {})
})

test('a ref that cannot be read leaves the other files their facts', () => {
  const files = folder()
  const locked = join(files, 'shots', 'locked.png')
  writeFileSync(locked, png(10, 10))
  chmodSync(locked, 0o000)
  assert.deepEqual(factsOf(files, ['shots/bad\0name.png', `shots/${'x'.repeat(5000)}.png`, 'shots/locked.png', 'shots/tall.png']), {
    'shots/tall.png': { size: 40, width: 1200, height: 6000 },
  })
})
