#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DIR } from './home.ts'
import { outputFlags, printJson } from './output.ts'
import { talkReport, type TalkLine } from '../core/talk-log.ts'

const out = outputFlags(process.argv.slice(2)), back = Number(out.args[0] ?? 0)
if (!Number.isInteger(back) || back < 0) { console.error('kage talks takes how many talks to go back, like kage talks 1'); process.exit(2) }
const dir = join(DIR, 'talk', 'log')
const files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.jsonl')).sort().reverse() : []
const file = files[back]
if (!file) { console.log(files.length ? `Only ${files.length} talks are kept.` : 'No talk is kept yet. Each voice talk from now on leaves one.'); process.exit(0) }
const lines = readFileSync(join(dir, file), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as TalkLine)
if (out.json) await printJson(lines, out.jq)
else console.log(`Talk of ${new Date(lines[0]!.at).toLocaleString('en-GB')} (${files.length} kept)\n\n${talkReport(lines)}`)
