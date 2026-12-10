import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startGoogle } from '../google-start.ts'
import { emptyProfile } from '../../core/owner-profile.ts'

function setup(initial: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initial))
  const g = startGoogle({ envFile: '/nowhere/env', dir: '/nowhere', config: { version: 1 }, connected: true, saved: { load: n => store.get(n) ?? undefined, save: (n, v) => void store.set(n, v) }, profile: { get: emptyProfile }, say: async () => true, claude: { facts: () => ({ gmail: false, calendar: false }), tools: () => [] } })
  return { g, store }
}

test('with no trouble the connector list gets no reason', () => {
  assert.deepEqual(setup().g.trouble(), {})
})

test('a revoked grant shows as the Google trouble, and signing in again clears it', () => {
  const t = setup({ 'google-trouble': 'Sign in to Google again.' })
  assert.deepEqual(t.g.trouble(), { google: 'Sign in to Google again.' })
  t.g.clearTrouble()
  assert.deepEqual(t.g.trouble(), {})
})

test('a watch that cannot run shows as Google trouble too, and a revoked grant is said first', () => {
  const t = setup({ 'gmail-watch-trouble': 'The Gmail watch cannot run.' })
  assert.deepEqual(t.g.trouble(), { google: 'The Gmail watch cannot run.' })
  t.store.set('google-trouble', 'Sign in to Google again.')
  assert.deepEqual(t.g.trouble(), { google: 'Sign in to Google again.' })
})
