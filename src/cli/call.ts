#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { settings } from './home.ts'
import { askRunning, die } from './hub-ask.ts'

const { config } = settings()
const command = config.connectors?.call?.command
if (!command) {
  console.error(`Run kage config set connectors.call.command '<command that places the call>'. It gets the code in $KAGE_CALL_CODE.`)
  process.exit(1)
}
const r = await askRunning<{ code?: string; refused?: string }>({ type: 'callcode' }, () => die('No call: Kage did not answer.'))
if (!r.code) { console.error(`No call: ${r.refused ?? 'the hub gave no code'}. Set voiceToken in secrets.json and restart.`); process.exit(1) }
const run = spawnSync(command, { shell: true, stdio: 'inherit', env: { ...process.env, KAGE_CALL_CODE: r.code } })
process.exit(run.status ?? 1)
