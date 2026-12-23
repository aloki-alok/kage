import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { optionSaver } from '../option-save.ts'

function setup(config: object = {}, secrets: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-options-')), read = (f: string) => JSON.parse(readFileSync(join(dir, f), 'utf8'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, ...config }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify(secrets))
  const calls: unknown[][] = []
  let reloads = 0
  const save = optionSaver({ envFile: join(dir, 'env'), reload: () => { reloads++ }, saveKey: async (...a) => { calls.push(a); return { ok: true, text: 'Checked and saved.' } } })
  return { save, calls, config: () => read('config.json'), secrets: () => read('secrets.json'), reloads: () => reloads }
}

test('a setting is saved beside the others, and emptying it goes back to the usual value', async () => {
  const t = setup({ connectors: { sms: { from: '+14155550100' } } })
  assert.deepEqual(await t.save('connectors.sms.perHour', '12'), { ok: true, text: 'Saved. Applies when Kage is quiet.' })
  assert.deepEqual(t.config().connectors.sms, { from: '+14155550100', perHour: 12 })
  await t.save('connectors.sms.perHour', '')
  assert.deepEqual(t.config().connectors.sms, { from: '+14155550100' })
  assert.equal(t.reloads(), 2)
})

test('a setting the app does not offer, or a value out of range, changes nothing', async () => {
  const t = setup()
  for (const [key, value] of [['connectors.call.command', '/bin/sh'], ['kagelets.dbRead.command', 'x'], ['secrets.voiceToken', 'x'], ['__proto__.on', true], ['connectors.sms.port', '22']] as const) assert.ok('refused' in await t.save(key, value), key)
  assert.deepEqual(t.config(), { version: 1 })
  assert.equal(t.reloads(), 0)
})

test('Slack and text message keys go through the check their connector already has', async () => {
  const t = setup()
  assert.deepEqual(await t.save('telnyxApiKey', 'KEY1'), { ok: true, text: 'Checked and saved.' })
  assert.deepEqual(t.calls, [['sms', 'telnyxApiKey', 'KEY1']])
  assert.deepEqual(t.secrets(), {})
})

test('a made token is shown once, saved, and new each time', async () => {
  const t = setup({}, { voiceToken: 'old' })
  const first = await t.save('voiceToken', true), second = await t.save('voiceToken', true)
  assert.ok('made' in first && 'made' in second && first.made && second.made)
  assert.notEqual(first.made, second.made)
  assert.equal(t.secrets().voiceToken, second.made)
  assert.ok('refused' in await t.save('voiceToken', 'one I picked'))
})

test('a folder that does not exist or an address that is not one is refused, so the hub never drops the whole file', async () => {
  const t = setup()
  assert.match((await t.save('harness.cwd', '/no/such/folder') as { refused: string }).refused, /folder that exists/)
  assert.match((await t.save('connectors.whatsapp.wahaUrl', 'not a url') as { refused: string }).refused, /web address/)
  assert.deepEqual(t.config(), { version: 1 })
  assert.ok('ok' in await t.save('harness.cwd', tmpdir()))
})
