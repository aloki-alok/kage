import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connectFlow } from '../../hub/connect-oauth.ts'

const CLI = new URL('../connect.ts', import.meta.url).pathname
const NAMES = ['github', 'browser', 'email', 'voice', 'siri', 'whatsapp', 'meeting', 'sms', 'slack', 'google']

function world() {
  const dir = mkdtempSync(join(tmpdir(), 'kage-names-'))
  writeFileSync(`${dir}/config.json`, JSON.stringify({ version: 1, connectors: { email: { address: 'k@x.io', queue: 'https://sqs.x/q', ownerEmail: 'o@x.io' }, sms: { provider: 'twilio', from: '+14155550100', publicUrl: 'https://x/sms', accountSid: 'AC' } } }))
  writeFileSync(`${dir}/secrets.json`, JSON.stringify({ voiceToken: 'v', siriToken: 's', twilioAuthToken: 't', waha: { WAHA_API_KEY: 'k', WHATSAPP_HOOK_HMAC_KEY: 'h' } }), { mode: 0o600 })
  return dir
}

const run = (dir: string, args: string[]) => {
  const { KAGE_THREAD: _, KAGE_SESSION: __, ...base } = process.env
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...base, KAGE_ENV: `${dir}/env` } })
  return (r.stdout + r.stderr).trim()
}

test('kage connector on names every connector when the name is wrong', () => {
  assert.equal(run(world(), ['nope']), 'kage connector on takes github, browser, email, voice, siri, whatsapp, meeting, sms, slack or google, not nope.')
})

test('the five switched connectors write on: false, and on again removes it', () => {
  const dir = world()
  const flag = (n: string) => JSON.parse(readFileSync(`${dir}/config.json`, 'utf8')).connectors[n]?.on
  for (const name of ['email', 'voice', 'siri', 'whatsapp', 'sms']) {
    assert.match(run(dir, [name, 'off']), new RegExp(`^${name} is off\\.`))
    assert.equal(flag(name), false, name)
    assert.match(run(dir, [name]), new RegExp(`^${name} is on\\.`))
    assert.equal(flag(name), undefined, name)
  }
})

test('the app connects and disconnects these names and no other', async () => {
  const flow = connectFlow({ envFile: `${world()}/env` })
  for (const name of NAMES.filter(n => !['github', 'slack', 'google'].includes(n))) assert.ok('unsupported' in await flow.start(name, 'x'), name)
  assert.deepEqual(await flow.start('nope', 'x'), { refused: 'Kage cannot connect nope.' })
  assert.deepEqual(flow.off('nope'), { refused: 'Kage cannot disconnect nope.' })
  for (const name of NAMES) assert.doesNotMatch(JSON.stringify(flow.off(name)), /cannot disconnect/, name)
})
