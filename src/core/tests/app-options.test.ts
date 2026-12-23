import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { APP_OPTIONS, optionOf, optionRows, readOption } from '../app-options.ts'
import { settingDocs } from '../setting-docs.ts'
import type { Config, Secrets } from '../config.ts'

const docs = readFileSync(new URL('../../../docs/settings.md', import.meta.url), 'utf8')
const config = (more: object = {}) => ({ version: 1, ...more }) as Config
const option = (key: string) => { const o = optionOf(key); assert.ok(o, key); return o }

test('every setting the app offers is in docs/settings.md, once, with the default the docs name', () => {
  const rows = settingDocs(docs)
  assert.equal(new Set(APP_OPTIONS.map(o => o.key)).size, APP_OPTIONS.length)
  for (const o of APP_OPTIONS) {
    const row = rows.find(r => r.key === o.key)
    assert.ok(row || docs.includes(`\`${o.key}\``), `${o.key} is not in the docs`)
    if (row && o.fallback !== undefined && o.kind !== 'switch') assert.ok(row.default.includes(String(o.fallback)), `${o.key}: the app says ${o.fallback}, the docs say ${row.default}`)
  }
})

test('nothing that runs a program can be set from the app', () => {
  assert.deepEqual(APP_OPTIONS.filter(o => /command|commands|dbRead|hookHost|agentApi/i.test(o.key)).map(o => o.key), [])
})

test('a secret shows only whether it is saved, never what it is', () => {
  const rows = optionRows({ config: config(), secrets: { slack: { bot: 'xoxb-private' }, voiceToken: 'private-too' } as Secrets })
  assert.equal(JSON.stringify(rows).includes('private'), false)
  assert.equal(rows.find(r => r.key === 'slack.bot')?.saved, true)
  assert.equal(rows.find(r => r.key === 'slack.user')?.saved, false)
  assert.equal(rows.find(r => r.key === 'voiceToken')?.saved, true)
})

test('text message settings follow the provider', () => {
  const keys = (provider?: string) => optionRows({ config: config(provider ? { connectors: { sms: { provider } } } : {}), secrets: {} as Secrets }).map(r => r.key)
  assert.equal(keys().includes('telnyxApiKey') && !keys().includes('twilioAuthToken'), true)
  assert.equal(keys('twilio').includes('twilioAuthToken') && !keys('twilio').includes('telnyxApiKey'), true)
})

test('a value outside its limits is refused with the limit, and empty goes back to the usual value', () => {
  assert.deepEqual(readOption(option('connectors.sms.port'), '80'), { refused: 'Local port is a whole number from 1024 to 65535. Nothing was saved.' })
  assert.deepEqual(readOption(option('connectors.sms.port'), '9000'), { value: 9000 })
  assert.deepEqual(readOption(option('connectors.sms.port'), ''), { value: undefined })
  assert.ok('refused' in readOption(option('harness.maxSessions'), 0))
  assert.deepEqual(readOption(option('jobs.dailyUsd'), '2.5'), { value: 2.5 })
  assert.ok('refused' in readOption(option('connectors.sms.from'), '5550100'))
  assert.ok('refused' in readOption(option('connectors.sms.on'), 'yes'))
  assert.deepEqual(readOption(option('connectors.browser.block'), 'bank.example.com\n\n mail.example.com '), { value: ['bank.example.com', 'mail.example.com'] })
  assert.deepEqual(readOption(option('harness.sandbox'), 'false'), { value: false })
  assert.ok('refused' in readOption(option('harness.sandbox'), 'maybe'))
  assert.ok('refused' in readOption(option('claudeToken'), 'sk-other'))
})
