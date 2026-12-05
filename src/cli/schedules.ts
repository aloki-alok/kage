#!/usr/bin/env node
import { DB, placeNamer } from './home.ts'
import { outputFlags, printJson } from './output.ts'
import { scheduleRowsIn } from '../runtime/schedule-list.ts'

const out = outputFlags(process.argv.slice(2))
const rows = scheduleRowsIn(DB, placeNamer(), Date.now())
if (out.json) { await printJson(rows, out.jq); process.exit(0) }
if (!rows.length) { console.log('No schedules or watches.'); process.exit(0) }
const width = process.stdout.columns || 80
const fit = (line: string) => (line.length > width ? `${line.slice(0, width - 1)}…` : line)
for (const r of rows) {
  console.log(fit(`${r.id}  ${r.place}${r.fromOwner ? '' : ' (teammate)'}  ${r.when}${r.model ? `, on ${r.model}` : ''}`))
  if (r.trigger) console.log(fit(`    ${r.trigger}`))
  if (r.blocked.length) console.log(fit(`    blocked: ${r.blocked.join(', ')}`))
  console.log(fit(`    ${r.prompt}`))
}
