import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { nextLink, pollLink, watchLink, type Link, type LinkEvent } from '../whatsapp-link.ts'

const asking: Link = { phase: 'asking' }

test('the sheet shows the QR it was given, replaces it with a fresher one, and finishes on WORKING', () => {
  const first = nextLink(asking, { kind: 'answer', answer: { type: 'whatsapp-link', status: 'SCAN_QR_CODE', qr: 'data:image/png;base64,AA' } })
  assert.deepEqual(first, { phase: 'scan', qr: 'data:image/png;base64,AA' })
  assert.deepEqual(nextLink(first, { kind: 'answer', answer: { type: 'whatsapp-link', status: 'SCAN_QR_CODE', qr: 'data:image/png;base64,BB' } }), { phase: 'scan', qr: 'data:image/png;base64,BB' })
  assert.deepEqual(nextLink(first, { kind: 'answer', answer: { type: 'whatsapp-link', status: 'WORKING' } }), { phase: 'done' })
  assert.deepEqual(nextLink({ phase: 'done' }, { kind: 'answer', answer: { type: 'whatsapp-link', status: 'SCAN_QR_CODE', qr: 'data:image/png;base64,CC' } }), { phase: 'done' })
})

test('a starting session keeps waiting, and a refusal shows its reason', () => {
  assert.deepEqual(nextLink(asking, { kind: 'answer', answer: { type: 'whatsapp-link', status: 'STARTING' } }), { phase: 'starting' })
  assert.deepEqual(nextLink({ phase: 'scan', qr: 'x' }, { kind: 'failed', why: 'The WhatsApp bridge is not running on this Mac.' }), { phase: 'failed', why: 'The WhatsApp bridge is not running on this Mac.' })
  assert.deepEqual(nextLink(asking, { kind: 'answer', answer: 5 }), asking)
})

test('polling asks the hub through the whatsapp-link action and turns a refusal into a failure', async () => {
  const real = globalThis.fetch
  const urls: string[] = []
  const bodies: string[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => { urls.push(url); bodies.push(String(init.body)); return urls.length === 1 ? new Response(JSON.stringify({ status: 'WORKING' }), { status: 200 }) : new Response(JSON.stringify({ refused: 'The WhatsApp bridge is not running on this Mac.' }), { status: 403 }) }) as typeof fetch
  try {
    assert.deepEqual(await pollLink(true), { kind: 'answer', answer: { status: 'WORKING' } })
    assert.deepEqual(await pollLink(false), { kind: 'failed', why: 'The WhatsApp bridge is not running on this Mac.' })
    assert.deepEqual(urls, ['/api/act/whatsapp-link', '/api/act/whatsapp-link'])
    assert.deepEqual(bodies, ['{"opening":true}', '{}'])
  } finally { globalThis.fetch = real }
})

async function watching(t: TestContext, answers: LinkEvent[]) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const asked: boolean[] = [], got: string[] = []
  const watch = watchLink(e => got.push(e.kind), async opening => { asked.push(opening); return answers.shift() ?? { kind: 'answer', answer: {} } })
  const after = async (ms: number) => { t.mock.timers.tick(ms); await new Promise(r => setImmediate(r)) }
  await after(0)
  return { asked, got, after, watch }
}
const down: LinkEvent = { kind: 'failed', why: 'x' }

test('after a failure it keeps asking, with a longer pause each time, never longer than half a minute', async t => {
  const w = await watching(t, Array.from({ length: 8 }, () => down))
  for (const pause of [3_000, 6_000, 12_000, 24_000, 30_000, 30_000]) {
    const before = w.asked.length
    await w.after(pause - 1)
    assert.equal(w.asked.length, before, `asked before ${pause}`)
    await w.after(1)
    assert.equal(w.asked.length, before + 1, `not asked at ${pause}`)
  }
  assert.deepEqual([w.asked[0], w.asked.slice(1).includes(true)], [true, false])
})

test('Try again asks at once, as an opening, and closing the sheet stops all asking', async t => {
  const w = await watching(t, [down, down])
  w.watch.retry()
  await w.after(0)
  assert.deepEqual(w.asked, [true, true])
  await w.after(3_000)
  assert.equal(w.asked.length, 3)
  w.watch.stop()
  await w.after(120_000)
  assert.equal(w.asked.length, 3)
})
