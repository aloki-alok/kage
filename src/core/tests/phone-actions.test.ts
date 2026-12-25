import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { appRoute, type AppAction, type AppRoute } from '../app-contract.ts'
import { APP_OPTIONS } from '../app-options.ts'
import { PHONE_ACTIONS, PHONE_QUESTIONS, PHONE_ROUTES, PHONE_TALK, phoneMay } from '../phone-actions.ts'

const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const contract = source('app-contract.ts')
const quoted = (text: string | undefined) => [...(text ?? '').matchAll(/'([\w-]+)'/g)].map(m => m[1]!)
const listOf = (name: string) => quoted(new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(contract)?.[1])
const sorted = (names: string[]) => [...names].sort()

test('every action has a decision for phones, so a new one cannot slip through', () => {
  const actions = listOf('APP_ACTIONS')
  assert.ok(actions.length > 10)
  assert.deepEqual(sorted(Object.keys(PHONE_ACTIONS)), sorted(actions))
})

test('every question, kind of request and talk step has a decision for phones', () => {
  const streamed = listOf('APP_STREAMED')
  const questions = [...quoted(/const APP_QUESTIONS = \[([^\]]*)\]/.exec(contract)?.[1]), ...streamed]
  assert.deepEqual(sorted(Object.keys(PHONE_QUESTIONS)), sorted(questions))
  const union = /export type AppRoute =\n((?: {2}\|.*\n)+)/.exec(contract)?.[1] ?? ''
  const kinds = [...union.matchAll(/kind: '([\w-]+)'/g)].map(m => m[1]!)
  assert.ok(kinds.length > 15)
  assert.deepEqual(sorted(Object.keys(PHONE_ROUTES)), sorted([...new Set(kinds)]))
  assert.deepEqual(sorted(Object.keys(PHONE_TALK)), sorted(quoted(/export type TalkStep = (.*)/.exec(source('talk.ts'))?.[1])))
})

const route = (method: string, path: string): AppRoute => appRoute(method, path, '127.0.0.1:8798', 8798)
const act = (action: AppAction, body: object) => phoneMay(route('POST', action === 'settings-save' ? '/api/settings' : `/api/act/${action}`), body).ok

const ALLOWED: [AppAction, object][] = [
  ['tell', { key: 'app:1', text: 'hi' }], ['tell', { key: 'app:1', text: 'hi', refs: ['a/b.png'] }], ['discuss', { key: 'app:1', text: 'why' }],
  ['start', { text: 'new chat' }], ['end', { key: 'app:1', cut: true }], ['verdict', { id: 'c1', behavior: 'allow' }], ['verdict', { id: 'c1', behavior: 'deny' }],
  ['inbox', { thread: 't', when: 'w', action: 'answer', text: 'yes' }], ['inbox', { thread: 't', when: 'w', action: 'send' }], ['inbox', { thread: 't', when: 'w', what: 'q', action: 'reopen' }],
  ['away', { on: true, minutes: 30 }], ['away', { on: false }], ['job', { id: 'j', action: 'pause' }], ['job', { id: 'j', action: 'resume' }],
  ['kagelet', { name: 'k', action: 'pause' }], ['kagelet', { name: 'k', action: 'resume' }],
  ['thread', { key: 'app:1', action: 'rename', title: 'x' }], ['thread', { key: 'app:1', action: 'archive' }], ['thread', { key: 'app:1', action: 'pin' }],
  ['settings-save', { talkVoice: 'aiden' }], ['settings-save', { talkLanguage: 'en_IN' }],
]

test('a phone may chat, answer, start, stop, pause, rename, archive and pick a voice', () => {
  for (const [action, body] of ALLOWED) assert.equal(act(action, body), true, `${action} ${JSON.stringify(body)}`)
})

const REFUSED: [AppAction, object][] = [
  ['connect', { connector: 'slack' }], ['disconnect', { connector: 'slack' }], ['whatsapp-link', { opening: true }], ['whatsapp-link', {}],
  ['connector-key', { connector: 'sms', key: 'telnyxApiKey', value: 'k' }], ['profile', { action: 'set', key: 'phone', value: '+15550100123' }], ['profile', { action: 'forget', key: 'name' }],
  ['verdict', { id: 'c1', behavior: 'allow', always: true }], ['job', { id: 'j', action: 'run' }],
  ['kagelet', { name: 'k', action: 'run' }], ['kagelet', { name: 'k', action: 'archive' }], ['kagelet', { name: 'k', action: 'restore' }],
  ['thread', { key: 'app:1', action: 'delete' }],
  ['settings-save', { talkHost: 'box' }], ['settings-save', { talkFolder: 'v' }], ['settings-save', { talkVoice: 'aiden', talkHost: 'box' }], ['settings-save', { channel: 'slack' }],
  ['settings-save', { phone: '+15550100123' }], ['settings-save', { kageName: 'other' }], ['settings-save', { gmailWatch: true }], ['settings-save', { name: 'x' }],
  ['settings-save', { sandbox: false }], ['settings-save', { autoUpdate: false }], ['settings-save', {}],
]

test('a phone cannot connect accounts, set keys, change settings or keep a yes for good', () => {
  for (const [action, body] of REFUSED) assert.equal(act(action, body), false, `${action} ${JSON.stringify(body)}`)
})

test('a phone changes no option at all, so the sandbox and auto-update stay as they are', () => {
  assert.ok(APP_OPTIONS.some(o => o.key === 'harness.sandbox') && APP_OPTIONS.some(o => o.key === 'autoUpdate'))
  for (const { key } of APP_OPTIONS) for (const value of [true, false, 'false', 'x']) assert.equal(act('option-set', { key, value }), false, key)
})

test('the fields to send on are the checked ones, so nothing extra rides along', () => {
  const got = phoneMay(route('POST', '/api/act/tell'), { key: 'app:1', text: 'hi', ownerKey: 'x', via: 'terminal', type: 'option-set' })
  assert.deepEqual(got, { ok: true, fields: { key: 'app:1', text: 'hi' } })
  for (const body of [undefined, null, 'text', [], { key: 1 }]) assert.equal(phoneMay(route('POST', '/api/act/tell'), body).ok, false)
})

test('a phone reads and uploads, and cannot run, mint, stop, sign in or reach another computer', () => {
  const yes = ['/api/ping', '/api/events', '/api/chat?key=app:1', '/api/cards', '/api/notes', '/api/kagelet?name=k', '/api/people', '/api/settings', '/api/file?ref=a/b.png', '/', '/assets/app.js',
    '/api/board', '/api/health', '/api/spend', '/api/threads', '/api/waiting', '/api/jobs', '/api/connectors']
  for (const path of yes) assert.equal(phoneMay(route('GET', path)).ok, true, path)
  for (const path of ['/api/upload?key=app:1', '/api/talk/start?key=app:1&talk=abcdefgh', '/api/talk/turn?talk=abcdefgh', '/api/talk/news?talk=abcdefgh', '/api/talk/end?talk=abcdefgh', '/api/talk/sample?voice=aiden'])
    assert.equal(phoneMay(route('POST', path)).ok, true, path)
  for (const path of ['/api/run/start', '/api/run/restart', '/api/run/update', '/api/run/check', '/api/run/tunnel', '/api/run/pair-chrome', '/mint', '/stop', '/api/talk/check?host=box', '/api/nothing'])
    assert.equal(phoneMay(route('POST', path)).ok, false, path)
  for (const path of ['/api/phone/on', '/api/phone/open', '/api/phone/allow', '/api/phone/remove'])
    assert.equal(phoneMay(route('POST', path)).ok, false, path)
  for (const path of ['/api/phone', '/open?t=x', '/oauth/callback?code=x', '/api/facts']) assert.equal(phoneMay(route('GET', path)).ok, false, path)
  assert.equal(phoneMay(appRoute('GET', '/api/cards', 'evil.example', 8798)).ok, false)
})

test('a phone may send a message with its id, so a repeat is known', () => {
  for (const action of ['tell', 'discuss'] as const) assert.deepEqual(phoneMay({ kind: 'act', action }, { key: 'dm', text: 'hi', sendId: 'm1-ab' }), { ok: true, fields: { key: 'dm', text: 'hi', sendId: 'm1-ab' } })
})

test('a phone searches the messages it may already read, and no other verb on that path', () => {
  assert.equal(phoneMay(route('GET', '/api/search?q=walnut')).ok, true)
  assert.equal(phoneMay(route('POST', '/api/search?q=walnut')).ok, false)
})

test('a phone neither lists nor removes standing permissions', () => {
  assert.equal(phoneMay(route('GET', '/api/permissions')).ok, false)
  assert.equal(phoneMay(route('POST', '/api/act/permission-remove'), { id: 'trust:T1' }).ok, false)
  assert.equal(route('GET', '/api/permissions').kind, 'permissions')
  assert.equal(route('POST', '/api/act/permission-remove').kind, 'act')
})
