import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choicesOf, emptyMeans, isRare, keepWarmChoices, modelChoices, readOptions, saveOption, startingValue, unitOf, type OptionRow } from '../options.ts'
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

test('a model is picked from one list, which keeps a saved model it does not know and says what an empty one means', () => {
  const schedule: OptionRow = { key: 'harness.jobModel', group: 'jobs', kind: 'text', label: 'Schedule model', choices: ['haiku', 'sonnet'] }
  assert.deepEqual(choicesOf(schedule), [{ value: '', label: 'Usual model' }, { value: 'haiku', label: 'Haiku' }, { value: 'sonnet', label: 'Sonnet' }])
  assert.deepEqual(choicesOf({ ...schedule, value: 'claude-test-9' })?.at(-1), { value: 'claude-test-9', label: 'claude-test-9' })
  assert.deepEqual(choicesOf({ ...schedule, value: 'haiku' })?.length, 3)
  assert.deepEqual(choicesOf({ ...schedule, kind: 'choice', fallback: 'sonnet' })?.map(c => c.value), ['haiku', 'sonnet'])
  assert.equal(choicesOf(row('harness.cwd', 'text')), undefined)
  assert.deepEqual(modelChoices('claude-test-9').map(c => c.label), ['Haiku', 'Sonnet', 'Opus', 'Fable', 'claude-test-9'])
})

test('how long the voice stays ready is a choice of three, and a time saved by hand stays in its place', () => {
  assert.deepEqual(keepWarmChoices(10), [{ value: '2', label: '2 min' }, { value: '10', label: '10 min' }, { value: '60', label: '1 hour' }])
  assert.deepEqual(keepWarmChoices(25).map(c => c.label), ['2 min', '10 min', '25 min', '1 hour'])
})
