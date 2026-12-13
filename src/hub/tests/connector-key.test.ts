import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectorKeySaver } from '../connector-key.ts'

function setup(config: object, check: (o: { provider: string; token: string }) => Promise<string>) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-keys-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, ...config }))
  writeFileSync(join(dir, 'secrets.json'), '{}\n')
  let reloads = 0
  const save = connectorKeySaver({ envFile: join(dir, 'env'), reload: () => { reloads++ }, checkSms: async o => check(o) as never })
  return { save, dir, reloads: () => reloads, secrets: () => JSON.parse(readFileSync(join(dir, 'secrets.json'), 'utf8')) as Record<string, unknown> }
}

test('a pasted Slack token is saved into secrets.json, checked by its prefix, and the hub reloads', async () => {
  const { save, secrets, reloads } = setup({}, async () => 'ok')
  assert.deepEqual(await save('slack', 'slack.bot', 'xoxb-123-abc'), { ok: true, text: 'Bot token saved for slack.' })
  assert.deepEqual(secrets(), { slack: { bot: 'xoxb-123-abc' } })
  assert.equal(reloads(), 1)
  assert.equal(((await save('slack', 'slack.user', 'xoxb-wrong-kind')) as { refused: string }).refused.includes('xoxp-'), true)
  assert.deepEqual(secrets(), { slack: { bot: 'xoxb-123-abc' } })
  assert.equal(((await save('slack', 'claudeToken', 'sk-test')) as { refused: string }).refused.includes('does not take'), true)
  assert.equal(((await save('slack', 'slack.app', 'xapp-1 2')) as { refused: string }).refused.includes('no spaces'), true)
  assert.equal(reloads(), 1)
})

test('an SMS key is checked with the provider before it is saved, and a refused key never lands', async () => {
  const sms = { from: '+14155550100', publicUrl: 'https://k.example.test/sms', provider: 'twilio', accountSid: 'ACtest123' }
  const refused = setup({ connectors: { sms } }, async () => 'auth')
  assert.equal(((await refused.save('sms', 'twilioAuthToken', 'bad-token')) as { refused: string }).refused.includes('refused that key'), true)
  assert.deepEqual(refused.secrets(), {})
  assert.equal(refused.reloads(), 0)
  const offline = setup({ connectors: { sms } }, async () => 'offline')
  const saved = await offline.save('sms', 'twilioAuthToken', 'tok-1')
  assert.equal('ok' in saved && saved.ok, true)
  assert.match('ok' in saved ? saved.text : '', /unchecked/)
  assert.deepEqual(offline.secrets(), { twilioAuthToken: 'tok-1' })
  assert.equal(offline.reloads(), 1)
})
