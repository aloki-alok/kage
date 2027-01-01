import { readFileSync } from 'node:fs'
import { printJson } from './output.ts'

export function logRow(raw: string) {
  const match = /^(\S+Z) (?:\[kage\] )?(.*)$/.exec(raw)
  return match && Number.isFinite(Date.parse(match[1]!)) ? { at: match[1], text: match[2]! } : { text: raw }
}

if (import.meta.main) {
  const lines = readFileSync(0, 'utf8').split('\n')
  if (lines.at(-1) === '') lines.pop()
  await printJson(lines.map(logRow))
}
