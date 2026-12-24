import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pictureSize } from '../picture-size.ts'

const png = (w: number, h: number) => { const b = Buffer.alloc(24); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b }
const gif = (w: number, h: number) => { const b = Buffer.alloc(10); b.write('GIF89a', 0, 'latin1'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b }
const jpeg = (w: number, h: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc2, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03])
const webp = (chunk: string, body: number[]) => { const b = Buffer.alloc(30 + body.length); b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); b.write(chunk, 12, 'latin1'); Buffer.from(body).copy(b, 20); return b }

test('the size of a PNG, GIF and JPEG comes from its header', () => {
  assert.deepEqual(pictureSize(png(1280, 6000)), { width: 1280, height: 6000 })
  assert.deepEqual(pictureSize(gif(320, 200)), { width: 320, height: 200 })
  assert.deepEqual(pictureSize(jpeg(4000, 1000)), { width: 4000, height: 1000 })
})

test('the size of each kind of WebP comes from its header', () => {
  assert.deepEqual(pictureSize(webp('VP8X', [0, 0, 0, 0, 0xff, 0x04, 0x00, 0x1f, 0x03, 0x00])), { width: 1280, height: 800 })
  assert.deepEqual(pictureSize(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x05, 0x20, 0x03])), { width: 1280, height: 800 })
  assert.deepEqual(pictureSize(webp('VP8L', [0x2f, 0xff, 0x04, 0xc8, 0x00])), { width: 1280, height: 801 })
})

test('anything that is not a picture header, or a cut one, has no size', () => {
  assert.equal(pictureSize(Buffer.from('%PDF-1.7 not a picture')), undefined)
  assert.equal(pictureSize(png(1280, 800).subarray(0, 18)), undefined)
  assert.equal(pictureSize(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00])), undefined)
  assert.equal(pictureSize(png(0, 800)), undefined)
})
