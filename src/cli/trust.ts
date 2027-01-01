#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { askReport, askReportText } from '../core/ask-report.ts'
import { trustTable } from '../core/trust.ts'
import { openLedgers } from '../runtime/ledger.ts'
import { trustLinesIn } from '../runtime/trust-store.ts'
import { askHub, DB, DIR, needHub, notRunning, refusal, unlessDead } from './home.ts'
import { ownerOnly, ownerSaysYes } from './hub-ask.ts'
import { outputFlags, printJson } from './output.ts'

const USAGE = 'Usage: kage trust list | asks | add <teammate id> <kind> <reach> | revoke <id>'
const out = outputFlags(process.argv.slice(2))
const [action = '', ...rest] = out.args
const arg = action === 'add' && rest.length < 3 ? '' : rest.join(' ')

if (action === 'list') {
  if (!existsSync(DB)) notRunning()
  const lines = trustLinesIn(DB)
  if (out.json) printJson(lines.filter(l => l.state !== 'revoked'), out.jq)
  else console.log(trustTable(lines))
} else if (action === 'asks' && !arg) {
  if (!existsSync(DB)) notRunning()
  const l = openLedgers(DIR)
  const report = askReport({ waiting: l.text('waiting'), cards: l.text('card-verdicts'), steps: l.text('trust-steps'), lines: trustLinesIn(DB), now: Date.now() })
  if (out.json) printJson(report, out.jq)
  else console.log(askReportText(report))
} else if ((action === 'revoke' || action === 'add') && arg) {
  ownerOnly('a session cannot change the trust record.')
  ownerSaysYes('change what Kage may do without asking')
  needHub()
  try {
    const r = await askHub<{ ok?: true; text?: string; refused?: string }>({ type: 'trust', action, id: arg })
    if (r.ok) console.error(`${r.text}.`)
    else { console.error(refusal(r.refused)); process.exitCode = 1 }
  } catch (e) { console.error(`Kage did not answer: ${unlessDead(e as Error)}`); process.exitCode = 1 }
} else { console.error(USAGE); process.exit(1) }
