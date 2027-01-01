#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { savedThreadsIn, threadMetaIn } from '../runtime/thread-list.ts'
import { boardAnswer } from '../core/board.ts'
import type { ThreadMeta } from '../core/thread-meta.ts'
import { askHub, DB, SOCK, unlessBlocked } from './home.ts'
import { outputFlags, printJson } from './output.ts'

const out = outputFlags(process.argv.slice(2).filter(a => a !== '--all'))
const everything = process.argv.includes('--all')
if (out.args.length) { console.error('Usage: kage thread list [--all] [--json]'); process.exit(2) }
if (!existsSync(DB)) { console.error(`No ${DB} yet: start Kage first.`); process.exit(3) }
const meta = threadMetaIn(DB)
const saved = savedThreadsIn(DB).filter(r => everything || meta[r.key]?.archived === undefined)
const board = existsSync(SOCK) ? boardAnswer(await askHub<unknown>({ type: 'board' }).catch(unlessBlocked)) : undefined
const live = new Map(board && 'live' in board ? board.live.live.map(t => [t.key, t.state]) : [])
const tags = (m: ThreadMeta) => [m.title && `  "${m.title}"`, m.pinned && '  pinned', m.muted && '  muted', m.archived !== undefined && '  archived'].filter(Boolean).join('')
const rows = saved.map(r => ({ key: r.key, place: r.place, state: live.get(r.key) ?? 'idle', lastSeen: r.lastSeen === null ? null : new Date(r.lastSeen).toISOString(), ...meta[r.key] }))
if (out.json) printJson(rows, out.jq)
else if (!rows.length) console.log('No threads yet.')
else {
  const width = (f: (r: typeof rows[number]) => string) => Math.max(...rows.map(r => f(r).length))
  const pw = width(r => r.place), kw = width(r => r.key)
  for (const r of rows) console.log(`${r.place.padEnd(pw)}  ${r.key.padEnd(kw)}  ${r.state.padEnd(8)}  ${r.lastSeen?.slice(0, 16).replace('T', ' ') ?? ''}${tags(r)}`.trimEnd())
}
if (board && 'refused' in board) console.error(`Live state left out: ${board.refused}.`)
