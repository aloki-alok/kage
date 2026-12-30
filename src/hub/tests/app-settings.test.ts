import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appSettings } from '../app-settings.ts'
import { optionRows } from '../../core/app-options.ts'
import { ownerProfile } from '../owner-profile.ts'
import type { Config } from '../../core/config.ts'

function setup(start: object = { version: 1, name: 'kage' }, runner: { state: string; cause?: string } = { state: 'ready' }, platform: NodeJS.Platform = 'darwin') {
  const dir = mkdtempSync(join(tmpdir(), 'kage-settings-'))
  const envFile = join(dir, 'env')
  writeFileSync(join(dir, 'config.json'), JSON.stringify(start))
  const store = new Map<string, unknown>()
  const profile = ownerProfile({ saved: { load: n => store.get(n), save: (n, v) => void store.set(n, v) }, say: async () => true, now: () => 5 })
  const away = { on: false, until: undefined as number | undefined }
  const running = start as Config
  const s = appSettings({ envFile, profile, running: () => running, runner: () => runner, away: () => away, platform })
  const onDisk = () => JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as Config
  return { s, profile, away, onDisk, dir }
}

delete process.env.KAGE_SESSION
delete process.env.KAGE_THREAD

test('the first-run save writes the profile and the config in one call, and says which part waits for a quiet Kage', () => {
  const t = setup()
  const r = t.s.save({ name: 'Sam', channel: 'app', phone: '+15550100123', notifications: true })
  assert.deepEqual(r, { ok: true, saved: [{ field: 'name', applies: 'now' }, { field: 'channel', applies: 'when Kage is quiet' }, { field: 'phone', applies: 'now' }, { field: 'notifications', applies: 'now' }] })
  assert.equal(t.profile.get().facts.name?.value, 'Sam')
  assert.equal(t.profile.get().facts.phone?.value, '+15550100123')
  assert.equal(t.profile.get().facts.phone?.source, 'asked')
  assert.equal(t.onDisk().owner?.channel, 'app')
  assert.equal(t.onDisk().app?.notifications, true)
})

test('a config setting that is saved but not running yet is listed as waiting until the hub restarts', () => {
  const t = setup()
  t.s.save({ channel: 'slack', kageName: 'kage-two' })
  const got = t.s.read() as { waiting: string[]; kage: { name: string } }
  assert.deepEqual(got.waiting, ['channel', 'kageName'])
  assert.equal(got.kage.name, 'kage-two')
})

test('a valid patch whose profile write throws saves nothing and answers refused', () => {
  const t = setup()
  const real = t.profile.set
  const broken = appSettings({ envFile: join(t.dir, 'env'), profile: { get: t.profile.get, forget: t.profile.forget, set: (k, v, s) => { if (k === 'phone') throw new Error('disk full'); real(k, v, s) } }, running: () => ({ version: 1 }), runner: () => ({ state: 'ready' }), away: () => ({ on: false }) })
  const r = broken.save({ name: 'Sam', phone: '+15550100123', channel: 'app' })
  assert.deepEqual(r, { refused: 'disk full' })
  assert.equal(t.profile.get().facts.name, undefined)
  assert.equal(t.onDisk().owner, undefined)
})

test('a valid patch whose config write throws restores the profile facts it changed', () => {
  const t = setup()
  t.s.save({ name: 'Old' })
  writeFileSync(join(t.dir, 'config.json'), '{ not json')
  const r = t.s.save({ name: 'Sam', phone: '+15550100123', channel: 'app' })
  assert.ok('refused' in r)
  assert.equal(t.profile.get().facts.name?.value, 'Old')
  assert.equal(t.profile.get().facts.phone, undefined)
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
  assert.deepEqual((t.s.read() as { owner: object; away: object }).owner, { name: 'Sam', phone: null, channel: null })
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

test('the app turns the Gmail watch on and off, and reads it back', () => {
  const t = setup()
  assert.equal((t.s.read() as { gmailWatch: boolean }).gmailWatch, false)
  assert.deepEqual(t.s.save({ gmailWatch: true }), { ok: true, saved: [{ field: 'gmailWatch', applies: 'when Kage is quiet' }] })
  assert.equal(t.onDisk().connectors?.google?.watch, true)
  assert.equal((t.s.read() as { gmailWatch: boolean }).gmailWatch, true)
  t.s.save({ gmailWatch: false })
  assert.equal((t.s.read() as { gmailWatch: boolean }).gmailWatch, false)
})

const USUAL = { folder: 'kage-voice', model: 'sonnet', perHour: 300, keepWarm: 10 }

test('voice settings apply to the next talk, so saving one never waits for a restart', () => {
  const t = setup()
  assert.deepEqual((t.s.read() as { talk: object }).talk, { on: true, voice: 'mac', host: null, language: '', ...USUAL })
  const saved = t.s.save({ talkVoice: 'serena', talkHost: 'my-pc' }) as { saved: { applies: string }[] }
  assert.deepEqual(saved.saved.map(s => s.applies), ['now', 'now'])
  assert.deepEqual(t.onDisk().talk, { voice: 'serena', host: 'my-pc' })
  const seen = t.s.read() as { talk: object; waiting: string[] }
  assert.deepEqual(seen.talk, { on: true, voice: 'serena', host: 'my-pc', language: '', ...USUAL })
  assert.deepEqual(seen.waiting, [])
  t.s.save({ talkLanguage: 'hi_IN' })
  assert.equal(t.onDisk().talk?.language, 'hi_IN')
  t.s.save({ talkLanguage: '' })
  assert.equal(t.onDisk().talk?.language, undefined)
  t.s.save({ talkHost: '' })
  assert.deepEqual((t.s.read() as { talk: object }).talk, { on: true, voice: 'serena', host: null, language: '', ...USUAL })
})

test('every voice setting can be changed from the app, and emptying one brings back the usual value', () => {
  const t = setup(), view = () => (t.s.read() as { talk: Record<string, unknown> }).talk
  t.s.save({ talkFolder: 'voices/kage', talkModel: 'claude-opus-5-6', talkPerHour: 60, talkKeepWarm: 30 })
  assert.deepEqual(view(), { on: true, voice: 'mac', host: null, language: '', folder: 'voices/kage', model: 'claude-opus-5-6', perHour: 60, keepWarm: 30 })
  t.s.save({ talkFolder: '', talkModel: '' })
  assert.deepEqual(view(), { on: true, voice: 'mac', host: null, language: '', ...USUAL, perHour: 60, keepWarm: 30 })
  assert.match((t.s.save({ talkPerHour: 0 }) as { refused: string }).refused, /talkPerHour is a whole number/)
  assert.match((t.s.save({ talkModel: '--resume' }) as { refused: string }).refused, /talkModel/)
})

test('voice is off where Kage does not run on a Mac, so the app shows no call button', () => {
  const onLinux = setup(undefined, undefined, 'linux').s.read() as { talk: { on: boolean; needsMac?: boolean } }
  assert.deepEqual([onLinux.talk.on, onLinux.talk.needsMac], [false, true])
})

test('the settings say whether nobody has used this Kage yet', () => {
  const t = setup()
  const read = (fresh?: () => boolean) => appSettings({ envFile: join(t.dir, 'env'), profile: t.profile, running: () => ({ version: 1 }), runner: () => ({ state: 'unchecked' }), away: () => ({ on: false }), ...fresh && { fresh } }).read().fresh
  assert.equal(read(() => true), true)
  assert.equal(read(() => false), false)
  assert.equal(read(), false)
})

test('an install is new only with no Slack, no home channel and no sessions', async () => {
  const { isNewInstall } = await import('../app-settings.ts')
  const nothing = { slackOff: true, slackTrouble: false, channel: undefined, sessions: 0 }
  assert.equal(isNewInstall(nothing), true)
  assert.equal(isNewInstall({ ...nothing, slackOff: false }), false)
  assert.equal(isNewInstall({ ...nothing, slackTrouble: true }), false)
  assert.equal(isNewInstall({ ...nothing, channel: 'app' }), false)
  assert.equal(isNewInstall({ ...nothing, sessions: 1 }), false)
})

test('a saved limit that is not running yet is listed as waiting by its name on the screen, and notifications never wait', () => {
  const t = setup()
  const label = optionRows({ config: { version: 1 } as Config, secrets: {} }).find(o => o.key === 'jobs.dailyUsd')!.label
  writeFileSync(join(t.dir, 'config.json'), JSON.stringify({ version: 1, name: 'kage', jobs: { dailyUsd: 2.5 }, app: { notifications: false } }))
  assert.deepEqual((t.s.read() as { waiting: string[] }).waiting, [label])
})

test('the read says whether Kage has a way to call the phone', () => {
  const calls = (start?: object) => (setup(start).s.read() as { calls: boolean }).calls
  assert.equal(calls(), false)
  const t = setup({ version: 1, connectors: { call: { command: '/bin/dial' } } }), can = () => (t.s.read() as { calls: boolean }).calls
  assert.equal(can(), false, 'a call also needs the voice token')
  writeFileSync(join(t.dir, 'secrets.json'), JSON.stringify({ voiceToken: 'test-voice-token-0123456789abcdef' }), { mode: 0o600 })
  assert.equal(can(), true)
  writeFileSync(join(t.dir, 'config.json'), JSON.stringify({ version: 1 }))
  assert.equal(can(), false, 'a voice token alone calls nobody')
})
