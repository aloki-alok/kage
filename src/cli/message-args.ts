import { readFileSync } from 'node:fs'

import { checkFilter, outputFlags } from './output.ts'

const UNIT: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000 }

function firstWordAt(args: string[], before: number) {
  let words = 0
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--jq') i++
    else if (args[i] !== '--json' && words++ === before) return i
  }
  return args.length
}

function outputAround(args: string[], before: number) {
  const at = firstWordAt(args, before), first = args.slice(at, at + 1), rest = args.slice(at + 1)
  const onlyFlags = rest.every((a, i) => a === '--json' || a === '--jq' || rest[i - 1] === '--jq')
  const out = outputFlags([...args.slice(0, at), ...onlyFlags ? rest : []])
  checkFilter(out.jq)
  return { out, words: [...out.args, ...first, ...onlyFlags ? [] : rest] }
}

export function messageArgs(argv: string[], usage: string, { wordsBefore }: { wordsBefore: number }) {
  const wait = argv.includes('--wait')
  const at = argv.indexOf('--timeout')
  const span = at >= 0 ? /^(\d+)([smh])$/.exec(argv[at + 1] ?? '') : ['30m', '30', 'm']
  if (!span) { console.error(`${usage}\n--timeout takes a number and s, m or h, like 90s or 30m.`); process.exit(2) }
  const { out, words } = outputAround(argv.filter((a, i) => a !== '--wait' && (at < 0 || (i !== at && i !== at + 1))), wordsBefore)
  return { out, wait, span: span[0]!, timeoutMs: Number(span[1]) * UNIT[span[2]!]!, words }
}

export const messageOf = (words: string[]) => (words.length === 1 && words[0] === '-' ? readFileSync(0, 'utf8') : words.join(' ')).trim()
