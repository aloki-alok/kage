import { closeSync, openSync, readSync, statSync } from 'node:fs'

export function newLines(file: string, offset: number): { lines: string[]; offset: number } {
  let buf: Buffer
  try {
    const size = statSync(file).size
    if (size < offset) offset = 0
    if (size === offset) return { lines: [], offset }
    const fd = openSync(file, 'r')
    try {
      buf = Buffer.alloc(size - offset)
      buf = buf.subarray(0, readSync(fd, buf, 0, buf.length, offset))
    } finally { closeSync(fd) }
  } catch { return { lines: [], offset } }
  const end = buf.lastIndexOf(10)
  if (end < 0) return { lines: [], offset }
  return { lines: buf.subarray(0, end).toString('utf8').split('\n').filter(Boolean), offset: offset + end + 1 }
}

export type Window = { lines: string[]; from: number; to: number }

function linesIn(file: string, start: number, end: number): Window {
  const base = start > 0 ? start - 1 : 0
  let buf: Buffer
  try {
    const fd = openSync(file, 'r')
    try {
      buf = Buffer.alloc(Math.max(0, end - base))
      buf = buf.subarray(0, readSync(fd, buf, 0, buf.length, base))
    } finally { closeSync(fd) }
  } catch { return { lines: [], from: end, to: end } }
  const first = start > 0 ? buf.indexOf(10) + 1 : 0
  const last = buf.lastIndexOf(10)
  if (first === 0 && start > 0) return { lines: [], from: end, to: end }
  if (last < first) return { lines: [], from: base + first, to: base + first }
  return { lines: buf.subarray(first, last).toString('utf8').split('\n').filter(Boolean), from: base + first, to: base + last + 1 }
}

export function linesBefore(file: string, end: number, o: { span: number; most: number }): Window {
  for (let width = o.span; ; width *= 4) {
    const start = Math.max(0, end - width)
    const got = linesIn(file, start, end)
    if (got.lines.length || start === 0 || width >= o.most) return got
  }
}
