#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { savedThreadsIn } from '../runtime/thread-list.ts'
import { boardAnswer } from '../core/board.ts'
import { askHub, DB, SOCK } from './home.ts'
import { outputFlags, printJson } from './output.ts'

const out = outputFlags(process.argv.slice(2))
if (out.args.length) { console.error('Usage: kage thread list [--json]'); process.exit(2) }
if (!existsSync(DB)) { console.error(`No ${DB} yet: start Kage first.`); process.exit(3) }
const saved = savedThreadsIn(DB)
const board = existsSync(SOCK) ? boardAnswer(await askHub<unknown>({ type: 'board' }).catch(() => undefined)) : undefined
const live = new Map(board && 'live' in board ? board.live.live.map(t => [t.key, t.state]) : [])
const rows = saved.map(r => ({ key: r.key, place: r.place, state: live.get(r.key) ?? 'idle', lastSeen: r.lastSeen === null ? null : new Date(r.lastSeen).toISOString() }))
if (out.json) printJson(rows, out.jq)
else if (!rows.length) console.log('No threads yet.')
else {
  const width = (f: (r: typeof rows[number]) => string) => Math.max(...rows.map(r => f(r).length))
  const pw = width(r => r.place), kw = width(r => r.key)
  for (const r of rows) console.log(`${r.place.padEnd(pw)}  ${r.key.padEnd(kw)}  ${r.state.padEnd(8)}  ${r.lastSeen?.slice(0, 16).replace('T', ' ') ?? ''}`.trimEnd())
}
if (board && 'refused' in board) console.error(`Live state left out: ${board.refused}.`)
