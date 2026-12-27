import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ATTACHMENTS, actionFields, appRoute, contentType, cookieValue } from '../app-contract.ts'

const PORT = 18798
const at = (method: string, url: string, host = `127.0.0.1:${PORT}`) => appRoute(method, url, host, PORT)

test('whatsapp-link is an app action that takes no fields', () => {
  assert.deepEqual(actionFields('whatsapp-link', { ownerKey: 'x' }), {})
  assert.deepEqual(actionFields('whatsapp-link', { opening: true }), { opening: true })
  assert.deepEqual(actionFields('whatsapp-link', { opening: 'yes' }), {})
  assert.equal(actionFields('whatsapp-link', null), undefined)
  assert.deepEqual(appRoute('POST', '/api/act/whatsapp-link', '127.0.0.1:1', 1), { kind: 'act', action: 'whatsapp-link' })
})

test('a request from any Host but this computer on the app port is refused, so a rebound name cannot read the app', () => {
  for (const host of ['evil.example:18798', `127.0.0.1:${PORT + 1}`, '127.0.0.1', `0.0.0.0:${PORT}`, `[::1]:${PORT}`, undefined])
    assert.deepEqual(appRoute('GET', '/api/health', host, PORT).kind, 'refuse', String(host))
  assert.equal(at('GET', '/api/health', `localhost:${PORT}`).kind, 'ask')
})

test('the page may ask only the listed read questions', () => {
  assert.deepEqual(at('GET', '/api/health'), { kind: 'ask', question: 'health' })
  assert.deepEqual(at('GET', '/api/board'), { kind: 'ask', question: 'board' })
  for (const question of ['threads', 'waiting', 'jobs', 'connectors'])
    assert.deepEqual(at('GET', `/api/${question}`), { kind: 'ask', question }, question)
  for (const name of ['restart', 'say', 'relay', 'job', 'quiesce', 'update', 'board/x', ''])
    assert.deepEqual(at('GET', `/api/${name}`), { kind: 'refuse', status: 404, why: 'the app may not ask that' }, name)
  assert.equal(at('POST', '/api/health').kind, 'refuse')
})

test('the page may take only the listed actions, by POST only', () => {
  assert.deepEqual(at('POST', '/api/act/tell'), { kind: 'act', action: 'tell' })
  assert.deepEqual(at('POST', '/api/act/end'), { kind: 'act', action: 'end' })
  assert.deepEqual(at('POST', '/api/act/start'), { kind: 'act', action: 'start' })
  assert.deepEqual(at('POST', '/api/act/verdict'), { kind: 'act', action: 'verdict' })
  assert.deepEqual(at('POST', '/api/act/kagelet'), { kind: 'act', action: 'kagelet' })
  assert.deepEqual(at('POST', '/api/act/job'), { kind: 'act', action: 'job' })
  assert.equal(at('GET', '/api/act/tell').kind, 'refuse')
  for (const name of ['quiesce', 'reload', 'update', 'hold', 'tell/x', ''])
    assert.deepEqual(at('POST', `/api/act/${name}`), { kind: 'refuse', status: 404, why: 'the app may not do that' }, name)
})

test('an action takes only its own fields, each of the right type', () => {
  assert.deepEqual(actionFields('tell', { key: 'C0TEST1:1.1', text: 'hi', ownerKey: 'x', type: 'quiesce' }), { key: 'C0TEST1:1.1', text: 'hi' })
  assert.deepEqual(actionFields('end', { key: 'dm', cut: true }), { key: 'dm', cut: true })
  assert.deepEqual(actionFields('end', { key: 'dm' }), { key: 'dm', cut: false })
  for (const body of [null, 'x', { key: 1, text: 'hi' }, { key: 'dm' }, { text: 'hi' }])
    assert.equal(actionFields('tell', body), undefined, JSON.stringify(body))
  assert.equal(actionFields('end', { key: 'dm', cut: 'yes' }), undefined)
  assert.deepEqual(actionFields('start', { text: 'why did dials drop?', key: 'C0TEST1:1.1' }), { text: 'why did dials drop?' })
  assert.equal(actionFields('start', { text: 3 }), undefined)
  assert.deepEqual(actionFields('verdict', { id: 'abcde', behavior: 'allow', always: true, key: 'dm' }), { id: 'abcde', behavior: 'allow', always: true })
  assert.deepEqual(actionFields('verdict', { id: 'abcde', behavior: 'deny' }), { id: 'abcde', behavior: 'deny', always: false })
  for (const body of [{ id: 'abcde', behavior: 'maybe' }, { behavior: 'allow' }, { id: 'abcde', behavior: 'allow', always: 'yes' }])
    assert.equal(actionFields('verdict', body), undefined, JSON.stringify(body))
  assert.deepEqual(actionFields('inbox', { thread: 'C0TEST1:1.1', when: '2026-12-09T08:00:00.000Z', action: 'send', key: 'x' }), { thread: 'C0TEST1:1.1', when: '2026-12-09T08:00:00.000Z', action: 'send' })
  for (const body of [{ thread: 'C0TEST1:1.1', when: 'x', action: 'maybe' }, { when: 'x', action: 'send' }, { thread: 'C0TEST1:1.1', action: 'skip' }]) assert.equal(actionFields('inbox', body), undefined, JSON.stringify(body))
  assert.deepEqual(actionFields('inbox', { thread: 'C0TEST1:1.1', when: 'x', what: 'Which day?', action: 'answer', text: 'Monday', key: 'x' }), { thread: 'C0TEST1:1.1', when: 'x', what: 'Which day?', action: 'answer', text: 'Monday' })
  assert.equal(actionFields('inbox', { thread: 'C0TEST1:1.1', when: 'x', action: 'answer' }), undefined)
  assert.deepEqual(actionFields('inbox', { thread: 'C0TEST1:1.1', when: 'x', what: 'Which day?', action: 'reopen', key: 'x' }), { thread: 'C0TEST1:1.1', when: 'x', what: 'Which day?', action: 'reopen' })
  assert.equal(actionFields('inbox', { thread: 'C0TEST1:1.1', when: 'x', action: 'reopen' }), undefined, 'taking a question back names the question')
  assert.deepEqual(appRoute('POST', '/api/act/inbox', '127.0.0.1:1', 1), { kind: 'act', action: 'inbox' })
  assert.deepEqual(actionFields('kagelet', { name: 'dials', action: 'run', key: 'x' }), { name: 'dials', action: 'run' })
  for (const action of ['remove', 'revoke', 'unhold', 'tune']) assert.equal(actionFields('kagelet', { name: 'dials', action }), undefined, action)
  for (const action of ['archive', 'restore']) assert.deepEqual(actionFields('kagelet', { name: 'dials', action }), { name: 'dials', action })
  assert.deepEqual(actionFields('thread', { key: 'C0TEST1:1.1', action: 'rename', title: 'Beta', ownerKey: 'x' }), { key: 'C0TEST1:1.1', action: 'rename', title: 'Beta' })
  assert.deepEqual(actionFields('thread', { key: 'dm', action: 'pin' }), { key: 'dm', action: 'pin' })
  for (const body of [{ key: 'dm', action: 'drop' }, { action: 'pin' }, { key: 'dm', action: 'rename', title: 4 }, { key: 'dm' }]) assert.equal(actionFields('thread', body), undefined, JSON.stringify(body))
  assert.deepEqual(actionFields('job', { id: 'j1', action: 'pause' }), { id: 'j1', action: 'pause' })
  assert.deepEqual(actionFields('job', { id: 'j1', action: 'run' }), { id: 'j1', action: 'run' })
  for (const action of ['rm', 'add', 'tune']) assert.equal(actionFields('job', { id: 'j1', action }), undefined, action)
})

test("the page reads the open approval cards and Kage's notes to the owner by GET only", () => {
  assert.deepEqual(at('GET', '/api/cards'), { kind: 'cards' })
  assert.equal(at('POST', '/api/cards').kind, 'refuse')
  assert.deepEqual(at('GET', '/api/notes'), { kind: 'notes' })
  assert.deepEqual(at('GET', '/api/kagelet?name=dials'), { kind: 'kagelet', name: 'dials' })
  assert.equal(at('GET', '/api/kagelet').kind, 'refuse')
  assert.deepEqual(at('GET', '/api/spend'), { kind: 'ask', question: 'spend' })
  assert.deepEqual(at('GET', '/api/people'), { kind: 'people' })
  assert.equal(at('POST', '/api/notes').kind, 'refuse')
})

test('the page opens one live stream of changes, by GET only', () => {
  assert.deepEqual(at('GET', '/api/events'), { kind: 'events' })
  assert.equal(at('POST', '/api/events').kind, 'refuse')
})

test('the page reads one chat by its key, after or before an optional byte cursor, by GET only', () => {
  assert.deepEqual(at('GET', '/api/chat?key=slack%3AC1%3A5.5&after=10'), { kind: 'chat', key: 'slack:C1:5.5', at: { after: 10 } })
  assert.deepEqual(at('GET', '/api/chat?key=dm&before=0'), { kind: 'chat', key: 'dm', at: { before: 0 } })
  assert.deepEqual(at('GET', '/api/chat?key=dm'), { kind: 'chat', key: 'dm' })
  assert.deepEqual(at('GET', '/api/chat?key=dm&before=10&session=s-old1'), { kind: 'chat', key: 'dm', at: { before: 10, session: 's-old1' } })
  assert.deepEqual(at('GET', '/api/chat?key=dm&session=s-old1'), { kind: 'chat', key: 'dm', at: { tail: 's-old1' } })
  for (const bad of ['/api/chat', '/api/chat?key=', '/api/chat?key=dm&after=-1', '/api/chat?key=dm&after=ten', '/api/chat?key=dm&after=1e3', '/api/chat?key=dm&before=x', '/api/chat?key=dm&after=1&before=2', '/api/chat?key=dm&session=..%2Fsecret', '/api/chat?key=dm&after=1&session=s1', '/api/chat?key=dm&before=1&after=2&session=s1']) {
    assert.equal(at('GET', bad).kind === 'refuse' && (at('GET', bad) as { status: number }).status, 400, bad)
  }
  assert.equal(at('POST', '/api/chat?key=dm').kind, 'refuse')
})

test('the page uploads a file to one chat by POST only, with the chat key named', () => {
  assert.deepEqual(at('POST', '/api/upload?key=C0TEST1%3A1.1'), { kind: 'upload', key: 'C0TEST1:1.1' })
  for (const bad of ['/api/upload', '/api/upload?key=']) assert.equal(at('POST', bad).kind, 'refuse', bad)
  assert.equal(at('GET', '/api/upload?key=dm').kind, 'refuse')
})

test('a tell may carry saved file refs, and only well-formed ones', () => {
  assert.deepEqual(actionFields('tell', { key: 'dm', text: 'hi', refs: ['C0TEST1_1.1/a.png', 'C0TEST1_1.1/b.txt'] }), { key: 'dm', text: 'hi', files: 'C0TEST1_1.1/a.png,C0TEST1_1.1/b.txt' })
  assert.deepEqual(actionFields('tell', { key: 'dm', text: '', refs: ['C0TEST1_1.1/a.png'] }), { key: 'dm', text: '', files: 'C0TEST1_1.1/a.png' })
  assert.deepEqual(actionFields('tell', { key: 'dm', text: 'hi', sendId: 'm1-ab' }), { key: 'dm', text: 'hi', sendId: 'm1-ab' })
  for (const sendId of [7, '', 'a b', 'x'.repeat(65)]) assert.equal(actionFields('tell', { key: 'dm', text: 'hi', sendId }), undefined)
  assert.equal(actionFields('tell', { key: 'dm', text: 'hi', refs: ['../secret'] }), undefined)
  assert.equal(actionFields('tell', { key: 'dm', text: 'hi', refs: ['a/b.png', 7] }), undefined)
  assert.equal(actionFields('tell', { key: 'dm', text: 'hi', refs: Array(MAX_ATTACHMENTS + 1).fill('a/b.png') }), undefined)
  assert.ok(actionFields('tell', { key: 'dm', text: 'hi', refs: Array(MAX_ATTACHMENTS).fill('a/b.png') }), 'every file the app lets a person attach')
  assert.equal(actionFields('tell', { key: 'dm', text: 'hi', refs: 'a/b.png' }), undefined)
})

test('private discussion uses its own action so an older hub cannot mistake it for a Slack send', () => {
  assert.deepEqual(at('POST', '/api/act/discuss'), { kind: 'act', action: 'discuss' })
  assert.deepEqual(actionFields('discuss', { key: 'CTEST1:1.1', text: 'why?', refs: ['sample/test.txt'] }), { key: 'CTEST1:1.1', text: 'why?', files: 'sample/test.txt' })
})

test('a connector key save takes a connector, a field name and the pasted value, and nothing else', () => {
  assert.deepEqual(actionFields('connector-key', { connector: 'slack', key: 'slack.bot', value: 'xoxb-test-value' }), { connector: 'slack', key: 'slack.bot', value: 'xoxb-test-value' })
  assert.equal(actionFields('connector-key', { connector: 'slack', key: 'slack.bot', value: '' }), undefined)
  assert.equal(actionFields('connector-key', { connector: 'slack', key: 'slack.bot', value: 'x'.repeat(4097) }), undefined)
  assert.equal(actionFields('connector-key', { connector: 'SLACK', key: 'slack.bot', value: 'x' }), undefined)
  assert.equal(actionFields('connector-key', { connector: 'slack', key: 'slack/bot', value: 'x' }), undefined)
  assert.equal(actionFields('connector-key', { connector: 'slack', key: 'slack.bot', value: 7 }), undefined)
})

test('a request path that is not a valid URL gets 400, so a web page cannot crash the bridge with one', () => {
  for (const url of ['//[', '//a:b'])
    assert.deepEqual(at('GET', url), { kind: 'refuse', status: 400, why: 'that path is not valid' }, url)
})

test('mint and stop take only POST, and open takes its one-time token from the URL', () => {
  assert.deepEqual(at('POST', '/mint'), { kind: 'mint' })
  assert.deepEqual(at('POST', '/stop'), { kind: 'stop' })
  assert.equal(at('GET', '/mint').kind, 'refuse')
  assert.equal(at('GET', '/stop').kind, 'refuse')
  assert.deepEqual(at('GET', '/open?t=abc'), { kind: 'open', token: 'abc' })
  assert.deepEqual(at('GET', '/open'), { kind: 'open', token: '' })
})

test('a page path serves a built file, and a path with no file name falls back to the app page', () => {
  assert.deepEqual(at('GET', '/'), { kind: 'file', path: 'index.html' })
  assert.deepEqual(at('GET', '/chats/today'), { kind: 'file', path: 'index.html' })
  assert.deepEqual(at('GET', '/assets/index-abc.js'), { kind: 'file', path: 'assets/index-abc.js' })
  assert.deepEqual(at('HEAD', '/manifest.webmanifest'), { kind: 'file', path: 'manifest.webmanifest' })
  assert.equal(at('POST', '/').kind, 'refuse')
})

test('a path cannot climb out of the built folder or reach a hidden file', () => {
  for (const url of ['/%2e%2e/%2e%2e/owner.key', '/assets/..%2f..%2fowner.key', '/.env', '/a/.git/config', '/x%5c..%5cy.js', '/a%00.js']) {
    const route = at('GET', url)
    assert.equal(route.kind === 'file' && route.path.includes('..'), false, url)
  }
  assert.equal(at('GET', '/.env').kind, 'refuse')
  assert.equal(at('GET', '/a%00.js').kind, 'refuse')
  assert.equal(at('GET', '/assets/..%2f..%2fowner.key').kind, 'refuse')
  assert.equal(at('GET', '/%E0%A4%A').kind, 'refuse')
})

test('a built file gets its content type, and an unknown one is served as bytes', () => {
  assert.equal(contentType('index.html'), 'text/html; charset=utf-8')
  assert.equal(contentType('manifest.webmanifest'), 'application/manifest+json')
  assert.equal(contentType('assets/x.woff2'), 'font/woff2')
  assert.equal(contentType('assets/x.wasm'), 'application/wasm')
  assert.equal(contentType('notes'), 'application/octet-stream')
})

test('the session cookie is read by its exact name', () => {
  assert.equal(cookieValue('a=1; kage_app=s1; b=2', 'kage_app'), 's1')
  assert.equal(cookieValue('kage_app_old=x', 'kage_app'), undefined)
  assert.equal(cookieValue(undefined, 'kage_app'), undefined)
})

test('a saved file is named by its thread folder and its file name only, so no path can climb out of the files folder', () => {
  assert.deepEqual(at('GET', '/api/file?ref=C0TEST1_1795.1/F0TEST1-image.png'), { kind: 'saved', ref: 'C0TEST1_1795.1/F0TEST1-image.png' })
  assert.deepEqual(at('GET', '/api/file?ref=C0TEST1_1.1/Sales%20chart.png'), { kind: 'saved', ref: 'C0TEST1_1.1/Sales chart.png' })
  for (const ref of ['', 'image.png', '../owner.key', 'C0TEST1_1.1/../../owner.key', 'a/b/c.png', '.hidden/x.png', 'C0TEST1_1.1/.env', 'C0TEST1_1.1%2F..%2Fx', 'C0TEST1_1.1/%20x.png', 'C0TEST1_1.1\\x.png'])
    assert.equal(at('GET', `/api/file?ref=${ref}`).kind, 'refuse', ref)
  assert.equal(at('GET', '/api/file').kind, 'refuse')
  assert.equal(at('POST', '/api/file?ref=C0TEST1_1.1/x.png').kind, 'refuse')
})

test('settings are read by GET and saved by POST on the same path, and only the listed settings actions exist', () => {
  assert.deepEqual(at('GET', '/api/settings'), { kind: 'settings' })
  assert.deepEqual(at('POST', '/api/settings'), { kind: 'act', action: 'settings-save' })
  assert.deepEqual(at('POST', '/api/act/settings-save'), { kind: 'act', action: 'settings-save' })
  assert.deepEqual(at('POST', '/api/act/profile'), { kind: 'act', action: 'profile' })
  assert.deepEqual(at('POST', '/api/act/away'), { kind: 'act', action: 'away' })
  assert.equal(at('PUT', '/api/settings').kind, 'refuse')
  assert.equal(at('GET', `/api/settings`, 'evil.example:18798').kind, 'refuse')
})

test('the away action turns Away on for minutes, until a time, or off, and refuses anything else', () => {
  assert.deepEqual(actionFields('away', { on: false, ownerKey: 'x' }), { back: true })
  assert.deepEqual(actionFields('away', { on: true }), {})
  assert.deepEqual(actionFields('away', { on: true, minutes: 30, note: 'lunch' }), { minutes: 30, note: 'lunch' })
  assert.deepEqual(actionFields('away', { on: true, until: '18:30' }), { until: '18:30' })
  for (const body of [{}, { on: 'yes' }, { on: true, minutes: '30' }, { on: true, until: 5 }, { on: true, note: 3 }]) assert.equal(actionFields('away', body), undefined, JSON.stringify(body))
})

test('the settings and profile actions pass only a valid body to the hub', () => {
  assert.deepEqual(actionFields('settings-save', { name: 'Sam', channel: 'app', notifications: true, ownerKey: 'x' }), { name: 'Sam', channel: 'app', notifications: true })
  assert.equal(actionFields('settings-save', { name: 'Sam', token: 'x' }), undefined)
  assert.equal(actionFields('settings-save', {}), undefined)
  assert.deepEqual(actionFields('profile', { action: 'forget', key: 'phone' }), { action: 'forget', key: 'phone' })
  assert.equal(actionFields('profile', { action: 'set', key: 'phone', value: 'nope' }), undefined)
})

test('connect and disconnect take one connector name and nothing else, and are POST only', () => {
  assert.deepEqual(at('POST', '/api/act/connect'), { kind: 'act', action: 'connect' })
  assert.deepEqual(at('POST', '/api/act/disconnect'), { kind: 'act', action: 'disconnect' })
  assert.equal(at('GET', '/api/act/connect').kind, 'refuse')
  assert.deepEqual(actionFields('connect', { connector: 'slack', token: 'xoxe.xoxp-1' }), { connector: 'slack', token: 'xoxe.xoxp-1' })
  assert.equal(actionFields('connect', { connector: 'slack', token: 7 }), undefined)
  assert.deepEqual(actionFields('connect', { connector: 'google', redirect: 'http://evil.example.test', ownerKey: 'x' }), { connector: 'google' })
  assert.deepEqual(actionFields('disconnect', { connector: 'github' }), { connector: 'github' })
  for (const body of [null, {}, { connector: 4 }, { connector: 'Google' }, { connector: 'google; x' }, { connector: '' }])
    assert.equal(actionFields('connect', body), undefined, JSON.stringify(body))
})

test('the sign-in redirect is a GET with only a state, a code and an error, each short', () => {
  assert.deepEqual(at('GET', '/oauth/callback?state=s1&code=c1&other=x'), { kind: 'oauth', reply: { state: 's1', code: 'c1' } })
  assert.deepEqual(at('GET', '/oauth/callback?state=s1&error=access_denied'), { kind: 'oauth', reply: { state: 's1', error: 'access_denied' } })
  assert.equal(at('POST', '/oauth/callback').kind, 'refuse')
  assert.equal(at('GET', `/oauth/callback?code=${'x'.repeat(2049)}`).kind, 'refuse')
  assert.equal(at('GET', '/oauth/callback', 'evil.example:18798').kind, 'refuse')
})

test('a message search is a read of two to two hundred characters', () => {
  const route = (method: string, path: string) => appRoute(method, path, '127.0.0.1:8798', 8798)
  assert.deepEqual(route('GET', '/api/search?q=%20walnut%20'), { kind: 'search', query: 'walnut' })
  assert.equal(route('GET', '/api/search?q=w').kind, 'refuse')
  assert.equal(route('GET', `/api/search?q=${'w'.repeat(201)}`).kind, 'refuse')
  assert.equal(route('POST', '/api/search?q=walnut').kind, 'refuse')
})

test('the page may teach and forget voices by name, and a bad name or a bad switch is refused', () => {
  const kind = (step: string) => at('POST', `/api/talk/${step}`).kind
  for (const good of ['voices', 'whose', 'teach', 'teach?name=Asha', 'forget?name=Asha', 'only-me?on=0']) assert.equal(kind(good), 'talk', good)
  for (const bad of ['teach?name=', 'teach?name=%3Cb%3E', `forget?name=${'a'.repeat(41)}`, 'only-me', 'only-me?on=yes']) assert.equal(kind(bad), 'refuse', bad)
})
