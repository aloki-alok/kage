export type PictureSize = { width: number; height: number }

const sized = (width: number, height: number): PictureSize | undefined => (width > 0 && height > 0 ? { width, height } : undefined)
const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))
const be16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!
const le16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8)
const le24 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)
const be32 = (b: Uint8Array, at: number) => ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!
const FRAME_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])

function jpegSize(b: Uint8Array): PictureSize | undefined {
  let at = 2
  while (at + 9 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1]!
    if (FRAME_MARKERS.has(marker)) return sized(be16(b, at + 7), be16(b, at + 5))
    at += 2 + be16(b, at + 2)
  }
  return undefined
}

function webpSize(b: Uint8Array): PictureSize | undefined {
  const chunk = text(b, 12, 4)
  if (chunk === 'VP8X' && b.length >= 30) return sized(le24(b, 24) + 1, le24(b, 27) + 1)
  if (chunk === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return sized(le16(b, 26) & 0x3fff, le16(b, 28) & 0x3fff)
  if (chunk === 'VP8L' && b.length >= 25 && b[20] === 0x2f) return sized((b[21]! | ((b[22]! & 0x3f) << 8)) + 1, ((b[22]! >> 6) | (b[23]! << 2) | ((b[24]! & 0x0f) << 10)) + 1)
  return undefined
}

export function pictureSize(head: Uint8Array): PictureSize | undefined {
  if (head.length >= 24 && head[0] === 0x89 && text(head, 1, 3) === 'PNG' && text(head, 12, 4) === 'IHDR') return sized(be32(head, 16), be32(head, 20))
  if (head.length >= 10 && text(head, 0, 3) === 'GIF') return sized(le16(head, 6), le16(head, 8))
  if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) return jpegSize(head)
  if (head.length >= 16 && text(head, 0, 4) === 'RIFF' && text(head, 8, 4) === 'WEBP') return webpSize(head)
  return undefined
}
