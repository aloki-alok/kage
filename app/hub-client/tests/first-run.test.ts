import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firstRun } from '../first-run.ts'

const profile = { name: 'sol', channel: 'app' as const, phone: '+1 555 010 0000', notifications: true }

test('in preview nothing is written: no request leaves the app and every step answers ok', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (() => { throw new Error('preview must not call the hub') }) as typeof fetch
  try {
    assert.deepEqual(await firstRun.save(profile, true), { ok: true })
    assert.deepEqual(await firstRun.connect('slack', true), { ok: true })
  } finally { globalThis.fetch = real }
})

test('a hub without the settings route refuses with a line the owner can read', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch
  try {
    const result = await firstRun.save(profile, false)
    assert.equal(result.ok, false)
    assert.match((result as { why: string }).why, /next update/)
  } finally { globalThis.fetch = real }
})

test('first-run Google is a coming soon row with no sign-in action', async () => {
  const { accountRows } = await import('../accounts.ts')
  const google = accountRows().find(a => a.id === 'google')!
  assert.equal(google.action, undefined)
  assert.equal(google.soon, true)
  assert.equal(google.note, "Coming soon. Gmail and Calendar arrive with Kage's own Google sign-in")
})
