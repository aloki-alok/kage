import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextLink, pollLink, type Link } from '../whatsapp-link.ts'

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
