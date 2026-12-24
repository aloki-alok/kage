#!/usr/bin/env node
import { DB, DIR, placeNamer, settings } from './home.ts'
import { outputFlags, printJson } from './output.ts'
import { jobSpendSince } from '../core/ledgers.ts'
import { openLedgers } from '../runtime/ledger.ts'
import { scheduleRowsIn } from '../runtime/schedule-list.ts'

const out = outputFlags(process.argv.slice(2))
const rows = scheduleRowsIn(DB, placeNamer(), Date.now())
if (out.json) { await printJson(rows, out.jq); process.exit(0) }
if (!rows.length) { console.log('No schedules or watches.'); process.exit(0) }
const width = process.stdout.columns || 80
const fit = (line: string) => (line.length > width ? `${line.slice(0, width - 1)}…` : line)
const midnight = new Date().setHours(0, 0, 0, 0)
const spent = jobSpendSince(openLedgers(DIR).text('costs', new Date(midnight).toISOString()), midnight), budget = settings().config.jobs?.dailyUsd
console.log(`Jobs spent $${spent.toFixed(2)} today${budget == null ? '. No daily budget (jobs.dailyUsd).' : ` of the $${budget.toFixed(2)} budget (jobs.dailyUsd).`}`)
for (const r of rows) {
  console.log(fit(`${r.id}  ${r.place}${r.fromOwner ? '' : ' (teammate)'}  ${r.when}${r.model ? `, on ${r.model}` : ''}`))
  if (r.trigger) console.log(fit(`    ${r.trigger}`))
  if (r.issue) console.log(fit(`    ${r.issue.message}`))
  if (r.failedInARow || r.skipped) console.log(fit(`    ${r.failedInARow} failed and ${r.skipped} skipped since the last good run${r.lastSuccess ? ` on ${new Date(r.lastSuccess).toLocaleDateString()}` : ''}`))
  if (r.blocked.length) console.log(fit(`    blocked: ${r.blocked.join(', ')}`))
  console.log(fit(`    ${r.prompt}`))
}
