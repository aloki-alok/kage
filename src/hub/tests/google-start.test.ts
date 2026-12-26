import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startGoogle } from '../google-start.ts'
import { emptyProfile } from '../../core/owner-profile.ts'

function setup(initial: Record<string, unknown> = {}, envFile = '/nowhere/env') {
  const said: string[] = []
  const store = new Map<string, unknown>(Object.entries(initial))
  const g = startGoogle({ envFile, dir: '/nowhere', config: { version: 1 }, connected: true, saved: { load: n => store.get(n) ?? undefined, save: (n, v) => void store.set(n, v) }, profile: { get: emptyProfile }, say: async text => { said.push(text); return true } })
  return { g, store, said }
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

test('when Google takes the access back, the owner is told once, and again only after it worked in between', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-google-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ google: { access: 'old', refresh: 'r1' } }), { mode: 0o600 })
  writeFileSync(join(dir, 'oauth-apps.json'), JSON.stringify({ google: { clientId: 'gid' } }), { mode: 0o600 })
  let status = 400
  mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(status === 400 ? { error: 'invalid_grant' } : status === 200 ? { access_token: 'a' } : {}), { status }))
  t.after(() => { mock.restoreAll(); rmSync(dir, { recursive: true, force: true }) })
  const { g, said } = setup({}, join(dir, 'env')), read = (why = /Sign in to Google again/) => assert.rejects(g.api!.unread(0), why)
  await read()
  await read()
  assert.equal(said.length, 1)
  assert.match(said[0]!, /cannot read your Google mail or calendar.*Sign in to Google again/)
  g.clearTrouble()
  await read()
  assert.equal(said.length, 2)
  g.clearTrouble()
  status = 503
  await read(/Google answered 503/)
  assert.equal(said.length, 2)
  status = 200
  assert.deepEqual(await g.api!.unread(0), [])
  assert.equal(said.length, 2)
  const older = setup({ 'google-trouble': 'Sign in to Google again.' }, join(dir, 'env'))
  status = 400
  await assert.rejects(older.g.api!.unread(0))
  assert.equal(older.said.length, 1)
})
