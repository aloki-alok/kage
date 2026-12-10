import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appSettings } from '../app-settings.ts'
import { ownerProfile } from '../owner-profile.ts'
import type { Config } from '../../core/config.ts'

function setup(start: object = { version: 1, name: 'kage' }, runner: { state: string; cause?: string } = { state: 'ready' }) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-settings-'))
  const envFile = join(dir, 'env')
  writeFileSync(join(dir, 'config.json'), JSON.stringify(start))
  const store = new Map<string, unknown>()
  const profile = ownerProfile({ saved: { load: n => store.get(n), save: (n, v) => void store.set(n, v) }, say: async () => true, now: () => 5 })
  const away = { on: false, until: undefined as number | undefined }
  const running = start as Config
  const s = appSettings({ envFile, profile, running: () => running, runner: () => runner, away: () => away })
  const onDisk = () => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as Config
  return { s, profile, away, onDisk, dir }
}

delete process.env.KAGE_SESSION
delete process.env.KAGE_THREAD

test('the first-run save writes the profile and the config in one call, and says which part waits for a quiet Kage', () => {
  const t = setup()
  const r = t.s.save({ name: 'Sam', home: 'app', phone: '+15550100123', notifications: true })
  assert.deepEqual(r, { ok: true, saved: [{ field: 'name', applies: 'now' }, { field: 'home', applies: 'when Kage is quiet' }, { field: 'phone', applies: 'now' }, { field: 'notifications', applies: 'when Kage is quiet' }] })
  assert.equal(t.profile.get().facts.name?.value, 'Sam')
  assert.equal(t.profile.get().facts.phone?.value, '+15550100123')
  assert.equal(t.profile.get().facts.phone?.source, 'asked')
  assert.equal(t.onDisk().owner?.channel, 'app')
  assert.equal(t.onDisk().app?.notifications, true)
})

test('a config setting that is saved but not running yet is listed as waiting until the hub restarts', () => {
  const t = setup()
  t.s.save({ home: 'slack', kageName: 'kage-two' })
  const got = t.s.read() as { waiting: string[]; kage: { name: string } }
  assert.deepEqual(got.waiting, ['home', 'kageName'])
  assert.equal(got.kage.name, 'kage-two')
})

test('a bad config value saves nothing, not even the profile part', () => {
  const t = setup({ version: 1, harness: { cwd: '/tmp/x' } })
  const r = t.s.save({ name: 'Sam', kageName: 'bad name' })
  assert.ok('refused' in r)
  assert.equal(t.profile.get().facts.name, undefined)
})

test('an empty phone forgets it, and a learned phone cannot replace an asked one', () => {
  const t = setup()
  t.s.save({ phone: '+15550100123' })
  t.profile.set('phone', '+15550100999', 'learned')
  assert.equal(t.profile.get().facts.phone?.value, '+15550100123')
  t.s.save({ phone: '' })
  assert.equal(t.profile.get().facts.phone, undefined)
})

test('the profile edit sets and forgets a fact as asked, and the read lists every fact with its source', () => {
  const t = setup()
  assert.deepEqual(t.s.profile({ action: 'set', key: 'language', value: 'en' }), { text: 'Saved Language.' })
  const rows = (t.s.read() as { profile: { key: string; value: string; source: string }[] }).profile
  assert.deepEqual(rows.find(r => r.key === 'language'), { key: 'language', label: 'Language', value: 'en', source: 'asked' })
  assert.deepEqual(t.s.profile({ action: 'forget', key: 'language' }), { text: 'Forgot Language.' })
})

test('the read gives the footer a name, an Away state, and Claude Code as signed in, signed out or unknown', () => {
  const t = setup()
  t.s.save({ name: 'Sam' })
  t.away.on = true
  t.away.until = 99
  assert.deepEqual((t.s.read() as { owner: object; away: object }).owner, { name: 'Sam', phone: null, home: null })
  assert.deepEqual((t.s.read() as { away: object }).away, { on: true, until: 99 })
  assert.deepEqual((t.s.read() as { claude: object }).claude, { signedIn: true })
  assert.deepEqual((setup(undefined, { state: 'failing', cause: 'signed-out' }).s.read() as { claude: object }).claude, { signedIn: false, problem: 'signed-out' })
  assert.deepEqual((setup(undefined, { state: 'failing', cause: 'account' }).s.read() as { claude: object }).claude, { signedIn: null, problem: 'account' })
  assert.deepEqual((setup(undefined, { state: 'unchecked' }).s.read() as { claude: object }).claude, { signedIn: null })
})

test('the read never holds a token from secrets.json', () => {
  const t = setup()
  writeFileSync(join(t.dir, 'secrets.json'), JSON.stringify({ claudeToken: 'sk-ant-oat-FAKE-VALUE' }))
  assert.doesNotMatch(JSON.stringify(t.s.read()), /sk-ant-oat-FAKE-VALUE/)
})
