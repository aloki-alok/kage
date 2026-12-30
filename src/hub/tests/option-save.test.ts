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
  assert.deepEqual(await t.save('connectors.sms.perHour', '12'), { ok: true, text: 'Saved. Kage uses it once it finishes its current work.' })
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

const SLACK = { slack: { bot: 'xoxb-1', user: 'xoxp-1', app: 'xapp-1' } }

test('a setting that the next start would refuse is not saved, and the answer names what to fill in first', async () => {
  const t = setup({}, SLACK)
  const said = await t.save('slack.transport', 'http')
  assert.equal('refused' in said && said.refused, 'Kage could not start with that change, because the Signing secret for Slack is missing. Fill it in first. Nothing was saved.')
  assert.deepEqual(t.config(), { version: 1 })
  assert.equal(t.reloads(), 0)
})

test('the same setting is saved once the thing it needs is there', async () => {
  const t = setup({}, { slack: { ...SLACK.slack, signing: 'abc' } })
  assert.ok('ok' in await t.save('slack.transport', 'http'))
  assert.equal(t.config().slack.transport, 'http')
})

test('a value that boot rejects by its own rules is refused with that rule', async () => {
  const t = setup({}, SLACK)
  const odd = mkdtempSync(join(tmpdir(), "kage-it's-"))
  const said = await t.save('harness.cwd', odd)
  assert.match('refused' in said ? said.refused : '', /must not hold a quote.*Nothing was saved/)
  assert.deepEqual(t.config(), { version: 1 })
})

test('settings that already cannot start do not block an unrelated change', async () => {
  const t = setup()
  assert.ok('ok' in await t.save('connectors.sms.perHour', '12'))
})

test('with no Slack, a value that boot rejects by its own rules is still refused', async () => {
  const t = setup()
  const odd = mkdtempSync(join(tmpdir(), "kage-it's-"))
  const said = await t.save('harness.cwd', odd)
  assert.match('refused' in said ? said.refused : '', /must not hold a quote.*Nothing was saved/)
  assert.deepEqual(t.config(), { version: 1 })
})
