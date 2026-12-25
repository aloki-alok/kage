import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emptyMeans, isRare, readOptions, saveOption, startingValue, unitOf, type OptionRow } from '../options.ts'
import { runKage } from '../run.ts'

test('only well-formed settings reach the page, so a newer or broken hub cannot break it', () => {
  const good = { key: 'connectors.sms.perHour', group: 'sms', kind: 'number', label: 'Texts answered an hour', fallback: 30, value: 12 }
  assert.deepEqual(readOptions([good, { ...good, kind: 'slider' }, { key: 'x' }, null, 'nope']), [good])
  assert.deepEqual(readOptions(undefined), [])
})

test('a setting nobody changed shows its usual value as a hint, and a switch shows it as on', () => {
  assert.equal(startingValue({ key: 'a', group: 'g', kind: 'number', label: 'A', fallback: 30 }), '')
  assert.equal(startingValue({ key: 'a', group: 'g', kind: 'number', label: 'A', fallback: 30, value: 12 }), '12')
  assert.equal(startingValue({ key: 'a', group: 'g', kind: 'choice', label: 'A', fallback: 'auto' }), 'auto')
})

async function answering<T>(status: number, body: unknown, use: (sent: { url: string; body: string }[]) => Promise<T>) {
  const real = globalThis.fetch, sent: { url: string; body: string }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, body: String(init.body) }); return new Response(JSON.stringify(body), { status }) }) as typeof fetch
  try { return await use(sent) } finally { globalThis.fetch = real }
}

test('a save carries one key and value, and a made token comes back once', () => answering(200, { ok: true, text: 'Copy it now.', made: 'abc' }, async sent => {
  assert.deepEqual(await saveOption('voiceToken', true), { ok: true, text: 'Copy it now.', made: 'abc' })
  assert.deepEqual(sent, [{ url: '/api/act/option-set', body: JSON.stringify({ key: 'voiceToken', value: true }) }])
}))

test('a run gives its report, keeps only the fixes the app can offer, and says so when the hub could not', async () => {
  await answering(200, { ok: true, summary: 'Kage is starting.', fine: ['Waking up.'], problems: [] }, async sent => { assert.deepEqual(await runKage('start'), { ok: true, summary: 'Kage is starting.', fine: ['Waking up.'], problems: [] }); assert.equal(sent[0]?.url, '/api/run/start') })
  const problem = { say: 'Tailscale is not installed.', tone: 'bad', fix: { url: 'https://tailscale.com/download', label: 'Get Tailscale' } }
  await answering(200, { ok: false, summary: '1 thing needs attention.', fine: [], problems: [problem, { say: 7 }, { say: 'No way out.', tone: 'bad', fix: { url: 'javascript:alert(1)', label: 'x' } }] }, async () => assert.deepEqual((await runKage('tunnel')).problems, [problem, { say: 'No way out.', tone: 'bad' }]))
  await answering(500, null, async () => assert.deepEqual([(await runKage('check')).ok, (await runKage('check')).summary], [false, 'Kage could not do that. Try again.']))
})

const row = (key: string, kind: OptionRow['kind'] = 'number'): OptionRow => ({ key, group: 'g', kind, label: key })

test('ports, counts and other technical settings wait under More options, and money limits stay in front', () => {
  for (const key of ['connectors.sms.port', 'harness.maxSessions', 'kagelets.needsPerDay']) assert.equal(isRare(row(key)), true, key)
  assert.equal(isRare(row('harness.cwd', 'text')), true)
  assert.equal(isRare(row('slack.transport', 'choice')), true)
  for (const key of ['jobs.dailyUsd', 'kagelets.dailyUsd', 'kagelets.totalDailyUsd']) assert.equal(isRare(row(key)), false, key)
  assert.equal(isRare(row('harness.sandbox', 'choice')), false)
  assert.equal(isRare(row('slack.bot', 'secret')), false)
})

test('the unit and what an empty field means sit at the field, not in a sentence', () => {
  assert.deepEqual([unitOf('harness.idleMinutes'), unitOf('kagelets.dailyUsd'), unitOf('connectors.voice.perHour'), unitOf('connectors.sms.port')], ['min', '$ a day', 'an hour', undefined])
  assert.deepEqual([emptyMeans(row('jobs.dailyUsd')), emptyMeans(row('harness.cwd', 'text')), emptyMeans({ ...row('harness.maxSessions'), fallback: 4 }), emptyMeans(row('other', 'text'))], ['No limit', 'Home folder', '4', 'Not set'])
})
