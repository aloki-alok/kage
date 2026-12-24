import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectorKeySaver } from '../connector-key.ts'

type Verdict = { verdict: 'ok'; team?: string } | { verdict: 'auth'; error: string } | { verdict: 'offline' }
type SlackCheck = (token: string, kind: string) => Promise<Verdict>
const fine: SlackCheck = async () => ({ verdict: 'ok', team: 'T1' })

function setup(config: object, check: (o: { provider: string; token: string }) => Promise<string>, checkSlack: SlackCheck = fine) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-keys-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, ...config }))
  writeFileSync(join(dir, 'secrets.json'), '{}\n')
  let reloads = 0
  const save = connectorKeySaver({ envFile: join(dir, 'env'), reload: () => { reloads++ }, checkSms: async o => check(o) as never, checkSlack })
  return { save, dir, reloads: () => reloads, secrets: () => JSON.parse(readFileSync(join(dir, 'secrets.json'), 'utf8')) as Record<string, unknown> }
}

test('a pasted Slack token is checked, saved into secrets.json, and the hub reloads', async () => {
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


test('a Slack token that Slack refuses is never saved, and the answer never repeats it', async () => {
  const t = setup({}, async () => 'ok', async () => ({ verdict: 'auth', error: 'invalid_auth' }))
  for (const [key, pasted] of [['slack.bot', 'xoxb-wrong'], ['slack.user', 'xoxp-wrong'], ['slack.app', 'xapp-wrong']] as const) {
    const said = await t.save('slack', key, pasted)
    assert.match('refused' in said ? said.refused : '', /Slack refused that token.*Nothing was saved/, key)
    assert.equal(JSON.stringify(said).includes(pasted), false)
  }
  assert.deepEqual(t.secrets(), {})
  assert.equal(t.reloads(), 0)
})

test('with Slack out of reach the token is saved and the answer says it is unchecked', async () => {
  const t = setup({}, async () => 'ok', async () => ({ verdict: 'offline' }))
  const said = await t.save('slack', 'slack.app', 'xapp-1')
  assert.match('ok' in said ? said.text : '', /could not reach Slack.*unchecked/)
  assert.deepEqual(t.secrets(), { slack: { app: 'xapp-1' } })
})

test('a bot token from another workspace than the saved user token is refused, in both directions', async () => {
  const teams: SlackCheck = async token => ({ verdict: 'ok', team: token.endsWith('-other') ? 'T2' : 'T1' })
  for (const [first, second] of [[['slack.user', 'xoxp-1'], ['slack.bot', 'xoxb-other']], [['slack.bot', 'xoxb-1'], ['slack.user', 'xoxp-other']]] as const) {
    const t = setup({}, async () => 'ok', teams)
    await t.save('slack', first[0], first[1])
    const said = await t.save('slack', second[0], second[1])
    assert.match('refused' in said ? said.refused : '', /different Slack workspace.*Nothing was saved/)
    assert.equal(JSON.stringify(t.secrets()).includes(second[1]), false)
    assert.equal(t.reloads(), 1)
  }
})

test('a signing secret has no check at Slack, and the answer says so', async () => {
  const asked: string[] = []
  const t = setup({}, async () => 'ok', async token => { asked.push(token); return { verdict: 'ok' } })
  const said = await t.save('slack', 'slack.signing', 'abc123')
  assert.match('ok' in said ? said.text : '', /no way to check it/)
  assert.deepEqual(asked, [])
})
