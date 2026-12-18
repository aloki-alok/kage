import { closeSync, openSync, readSync, realpathSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import type { FileFacts } from '../core/app-contract.ts'
import { pictureSize } from '../core/picture-size.ts'

const HEAD_BYTES = 128 * 1024
const PICTURE = /\.(png|jpe?g|gif|webp)$/i
const NO_FILE = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'EACCES'])

function realOrNone(path: string): string | undefined {
  try {
    return realpathSync(path)
  } catch (e) {
    if (!NO_FILE.has((e as NodeJS.ErrnoException).code ?? '')) throw e
    return undefined
  }
}

function headOf(path: string): Uint8Array {
  const fd = openSync(path, 'r')
  try {
    const head = Buffer.alloc(HEAD_BYTES)
    return head.subarray(0, readSync(fd, head, 0, HEAD_BYTES, 0))
  } finally {
    closeSync(fd)
  }
}

function factsOfOne(top: string, ref: string): FileFacts | undefined {
  const real = realOrNone(join(top, ref))
  if (!real?.startsWith(top + sep)) return undefined
  const info = statSync(real)
  if (!info.isFile()) return undefined
  const size = PICTURE.test(ref) ? pictureSize(headOf(real)) : undefined
  return { size: info.size, ...size }
}

export function factsOf(root: string, refs: readonly string[]): Record<string, FileFacts> {
  const top = realOrNone(root)
  if (!top) return {}
  return Object.fromEntries([...new Set(refs)].flatMap(ref => { const facts = factsOfOne(top, ref); return facts ? [[ref, facts]] : [] }))
}
