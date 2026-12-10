import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectorSetupRows } from '../config.ts'

function dir(secrets: object) {
  const d = mkdtempSync(join(tmpdir(), 'kage-rows-'))
  writeFileSync(join(d, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(d, 'secrets.json'), JSON.stringify(secrets), { mode: 0o600 })
  return { envFile: join(d, 'env'), loaded: { config: { version: 1 as const }, secrets: secrets as never } }
}
const pick = (rows: ReturnType<typeof connectorSetupRows>) => rows.filter(r => r.name === 'google' || r.name === 'calendar').map(r => [r.name, r.state, r.via ?? null])

test('with Claude Gmail connected the Google row is on through Claude and calendar is its own off line', () => {
  const d = dir({})
  assert.deepEqual(pick(connectorSetupRows(d.envFile, d.loaded, {}, { gmail: true, calendar: false })), [['google', 'on', 'claude'], ['calendar', 'off', null]])
})

test('with nothing connected the Google row is off and says to connect in Claude', () => {
  const d = dir({})
  const rows = connectorSetupRows(d.envFile, d.loaded, {}, { gmail: false, calendar: false })
  assert.equal(rows.find(r => r.name === 'google')!.state, 'off')
  assert.equal(rows.find(r => r.name === 'google')!.step, 'Connect Gmail and Google Calendar in Claude, then come back')
})

test('the own Google app token turns the row on and names itself', () => {
  const d = dir({ google: { access: 'a', refresh: 'r' } })
  assert.deepEqual(pick(connectorSetupRows(d.envFile, d.loaded, {}, { gmail: false, calendar: false })), [['google', 'on', 'own'], ['calendar', 'on', 'own']])
})

test('trouble on the watch shows on the Google row', () => {
  const d = dir({})
  const g = connectorSetupRows(d.envFile, d.loaded, { google: 'The watch cannot run.' }, { gmail: true, calendar: false }).find(r => r.name === 'google')!
  assert.deepEqual([g.state, g.reason], ['trouble', 'The watch cannot run.'])
})
