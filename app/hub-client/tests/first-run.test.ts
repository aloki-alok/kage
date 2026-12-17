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

test('first-run rows show a button only for what the hub can finish, and the state for everything else', async () => {
  const { accountEnds } = await import('../accounts.ts')
  const view = (name: string, state: 'on' | 'off' | 'unset' | 'trouble', can?: 'connect' | 'link') => ({ name, title: name, state, failed: 0, ...(can && { can }) })
  const ends = accountEnds([view('slack', 'unset', 'connect'), view('whatsapp', 'trouble', 'link'), view('github', 'unset'), view('browser', 'on'), view('google', 'unset')])
  assert.deepEqual(ends, {
    slack: { button: { label: 'Add to Slack', action: 'connect' } },
    whatsapp: { button: { label: 'Link again', action: 'link' } },
    voice: { word: 'Coming soon' },
    sms: { word: 'Coming soon' },
    siri: { word: 'Coming soon' },
    google: { word: 'Coming soon' },
    github: { word: 'Coming soon' },
    chrome: { word: 'Allowed' },
    screen: { word: 'Coming soon' },
  })
})

test('first-run Google never calls the connect action, because it has no button', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (() => { throw new Error('no request expected') }) as typeof fetch
  try { assert.equal((await firstRun.connect('google', false)).ok, false) } finally { globalThis.fetch = real }
})

test('a work review asks for connected selections only and keeps drafts opt-in', async () => {
  const { reviewRequest } = await import('../first-run.ts')
  const request = reviewRequest(['slack', 'github'], ['github', 'google'], false)
  assert.match(request, /GitHub/)
  assert.doesNotMatch(request, /Slack|Google/)
  assert.match(request, /Ask before drafting/)
  assert.match(request, /before saving/)
  assert.match(reviewRequest([], [], true), /private drafts/)
})

test('preview and empty tasks stay local, a rejected start remains recoverable and acceptance returns the private chat', async () => {
  const real = globalThis.fetch
  const requests: string[] = []
  globalThis.fetch = async (url, options) => {
    requests.push(String(url))
    assert.deepEqual(JSON.parse(String(options?.body)), { text: 'Review' })
    return Response.json(requests.length === 1 ? { refused: 'paused' } : { key: 'mac:work', held: true })
  }
  try {
    assert.deepEqual(await firstRun.start('Review', true), { ok: true })
    assert.deepEqual(await firstRun.start(' ', false), { ok: true })
    assert.equal((await firstRun.start('Review', false)).ok, false)
    assert.deepEqual(await firstRun.start('Review', false), { ok: true, key: 'mac:work', held: true })
    assert.deepEqual(requests, ['/api/act/start', '/api/act/start'])
  } finally { globalThis.fetch = real }
})

test('a sign-in can open without a window handle and the URL stays out of the welcome screen', async () => {
  const real = globalThis.fetch
  const opened: string[] = []
  globalThis.fetch = async () => Response.json({ url: 'https://example.org/connect' })
  Object.assign(globalThis, { window: { open: (url: string) => { opened.push(url); return null } } })
  try {
    assert.deepEqual(await firstRun.connect('slack', false), { ok: true })
    assert.deepEqual(opened, ['https://example.org/connect'])
  } finally { globalThis.fetch = real; Reflect.deleteProperty(globalThis, 'window') }
})
