import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneRoute, servedPorts } from '../phone-serve.ts'

const NAME = 'box.tail1.ts.net'
const to = (proxy: string, path = '/') => ({ Handlers: { [path]: { Proxy: proxy } } })
const theirs = (more: object = {}, entry: object = to('http://127.0.0.1:4000'), host = NAME) => ({ TCP: { 8444: { HTTPS: true } }, Web: { [`${host}:8444`]: entry }, ...more })
const replaceable = (config: object) => phoneRoute(config, NAME, 8799).replaceable

test('a plain route to another local port may be replaced, and names that port', () => {
  assert.deepEqual([phoneRoute(theirs(), NAME, 8799).holder, replaceable(theirs())], ['other', 4000])
})

test('nothing else on port 8444 may be replaced', () => {
  for (const [what, config] of Object.entries({
    funnel: theirs({ AllowFunnel: { [`${NAME}:8444`]: true } }),
    foreground: theirs({ Foreground: { one: theirs() } }),
    'foreground only': { Foreground: { one: theirs() } },
    'TCP forward': { TCP: { 8444: { TCPForward: '127.0.0.1:4000' } } },
    'another path': theirs({}, to('http://127.0.0.1:4000', '/files')),
    'two paths': theirs({}, { Handlers: { '/': { Proxy: 'http://127.0.0.1:4000' }, '/x': { Proxy: 'http://127.0.0.1:4000' } } }),
    'another computer': theirs({}, to('http://10.0.0.2:4000')),
    'a folder': theirs({}, { Handlers: { '/': { Path: '/srv' } } }),
    'https target': theirs({}, to('https://127.0.0.1:4000')),
    'an old name': theirs({}, to('http://127.0.0.1:4000'), 'old.tail1.ts.net'),
    'two names': theirs({ Web: { [`${NAME}:8444`]: to('http://127.0.0.1:4000'), 'old.tail1.ts.net:8444': to('http://127.0.0.1:4000') } }),
  })) assert.equal(replaceable(config), undefined, what)
})

test('a TCP forward to the phone port counts also when it runs in the foreground', () => {
  const config = { Foreground: { one: { TCP: { 2222: { TCPForward: '127.0.0.1:8799' } } } } }
  assert.equal(phoneRoute(config, NAME, 8799).forwarded, true)
})

test('every served local port is skipped: foreground ones and TCP forwards too', () => {
  const config = { TCP: { 2222: { TCPForward: 'localhost:4001' } }, Foreground: { one: theirs() } }
  assert.deepEqual(servedPorts(config).sort(), [4000, 4001])
})

test('an entry for an old name that no TCP entry serves leaves the port free', () => {
  const left = { Web: { 'old.tail1.ts.net:8444': to('http://127.0.0.1:4000') } }
  assert.deepEqual([phoneRoute(left, NAME, 8799).holder, phoneRoute(left, NAME, 8799).leads], ['free', false])
})

test('only the entry under the present name counts, also beside one left from an old name', () => {
  const both = (now: string, old: string) => ({ TCP: { 8444: { HTTPS: true } }, Web: { [`${NAME}:8444`]: to(`http://127.0.0.1:${now}`), 'old.tail1.ts.net:8444': to(`http://127.0.0.1:${old}`) } })
  assert.equal(phoneRoute(both('8799', '4000'), NAME, 8799).holder, 'kage')
  assert.deepEqual([phoneRoute(both('4000', '8799'), NAME, 8799).holder, phoneRoute(both('4000', '8799'), NAME, 8799).leads], ['other', false])
})
