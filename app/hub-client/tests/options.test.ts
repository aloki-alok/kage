import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readOptions, saveOption, startingValue } from '../options.ts'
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

test('a run gives its lines, and one the hub could not do gives them as the reason', async () => {
  await answering(200, { ok: true, lines: ['Waking up.'] }, async sent => { assert.deepEqual(await runKage('start'), { ok: true, lines: ['Waking up.'] }); assert.equal(sent[0]?.url, '/api/run/start') })
  await answering(200, { ok: false, lines: ['Tailscale is not installed.'] }, async () => assert.deepEqual(await runKage('tunnel'), { ok: false, lines: ['Tailscale is not installed.'] }))
  await answering(500, null, async () => assert.equal((await runKage('check')).ok, false))
})
