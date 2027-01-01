import { readFileSync } from 'node:fs'

import { outputFlags } from './output.ts'

const UNIT: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000 }

export function messageArgs(argv: string[], usage: string) {
  const out = outputFlags(argv)
  const { args } = out
  const wait = args.includes('--wait')
  const at = args.indexOf('--timeout')
  const span = at >= 0 ? /^(\d+)([smh])$/.exec(args[at + 1] ?? '') : ['30m', '30', 'm']
  if (!span) { console.error(`${usage}\n--timeout takes a number and s, m or h, like 90s or 30m.`); process.exit(2) }
  const words = args.filter((a, i) => a !== '--wait' && (at < 0 || (i !== at && i !== at + 1)))
  return { out, wait, span: span[0]!, timeoutMs: Number(span[1]) * UNIT[span[2]!]!, words }
}

export const messageOf = (words: string[]) => (words.length === 1 && words[0] === '-' ? readFileSync(0, 'utf8') : words.join(' ')).trim()
