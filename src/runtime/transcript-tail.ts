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

export function tailLines(file: string, bytes: number): string[] {
  let size = 0
  try { size = statSync(file).size } catch { return [] }
  return linesIn(file, Math.max(0, size - bytes), size).lines
}

const LONGEST_LINE = 64 * 1024 * 1024
const PERSON_MARKS = ['"type":"user"', '"type":"queued_command"']
const typedByPerson = (line: Buffer) => !line.includes('"type":"tool_result"') || line.includes('"type":"text"')

function personLinesIn(buf: Buffer): string[] {
  const found = new Map<number, string>()
  for (const mark of PERSON_MARKS) for (let at = buf.indexOf(mark); at >= 0;) {
    const next = buf.indexOf(10, at), end = next < 0 ? buf.length : next, start = buf.lastIndexOf(10, at) + 1
    const line = buf.subarray(start, end)
    if (typedByPerson(line)) found.set(start, line.toString('utf8'))
    at = buf.indexOf(mark, end)
  }
  return [...found].sort((a, b) => a[0] - b[0]).map(([, line]) => line)
}

export function personLines(file: string, chunk = 8 * 1024 * 1024): string[] {
  let fd: number
  try { fd = openSync(file, 'r') } catch { return [] }
  try {
    const found: string[] = [], buf = Buffer.alloc(chunk)
    let rest: Buffer = Buffer.alloc(0)
    for (let n = readSync(fd, buf, 0, chunk, null); n > 0; n = readSync(fd, buf, 0, chunk, null)) {
      const data = Buffer.concat([rest, buf.subarray(0, n)]), whole = data.lastIndexOf(10) + 1
      for (const line of personLinesIn(data.subarray(0, whole))) found.push(line)
      rest = data.length - whole > LONGEST_LINE ? Buffer.alloc(0) : data.subarray(whole)
    }
    return [...found, ...personLinesIn(rest)]
  } finally { closeSync(fd) }
}
