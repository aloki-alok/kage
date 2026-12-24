import { test } from 'node:test'
import assert from 'node:assert/strict'
import { firstRun } from '../first-run.ts'

const profile = { name: 'sol', channel: 'app' as const, notifications: true }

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

test('setup offers only an account it can really start from that screen', async () => {
  const { offeredAccounts, canStartOne } = await import('../accounts.ts')
  const view = (name: string, state: 'on' | 'off' | 'unset' | 'trouble', can?: 'connect' | 'link' | 'disconnect') => ({ name, title: name, state, failed: 0, ...(can && { can }) })
  const ids = (list: ReturnType<typeof view>[]) => offeredAccounts(list).map(a => a.id)
  assert.deepEqual(ids([view('slack', 'unset'), view('whatsapp', 'unset'), view('github', 'unset', 'connect'), view('google', 'unset')]), [])
  assert.deepEqual(ids([view('slack', 'unset', 'connect'), view('whatsapp', 'unset')]), ['slack'])
  assert.deepEqual(ids([view('slack', 'on', 'disconnect'), view('whatsapp', 'trouble', 'link')]), ['slack', 'whatsapp'])
  assert.deepEqual(ids([view('slack', 'on', 'disconnect')]), ['slack'])
  assert.equal(canStartOne([view('slack', 'on', 'disconnect')]), false)
  assert.equal(canStartOne([view('slack', 'unset', 'connect')]), true)
})

test('a connector that was never set up says so, and does not claim it is coming', async () => {
  const { rowEnd } = await import('../connectors.ts')
  assert.deepEqual(rowEnd({ name: 'siri', state: 'unset' }), { word: 'Not set up' })
  assert.deepEqual(rowEnd({ name: 'google', state: 'unset' }), { word: 'Coming soon' })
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

test('a setup step saves only what it changed, and nothing at all when nothing changed', async () => {
  const real = globalThis.fetch
  const bodies: unknown[] = []
  globalThis.fetch = async (_, options) => { bodies.push(JSON.parse(String(options?.body))); return Response.json({ saved: [] }) }
  try {
    assert.deepEqual(await firstRun.save({}, false), { ok: true })
    await firstRun.save({ name: 'sol' }, false)
    assert.deepEqual(bodies, [{ kageName: 'sol' }])
  } finally { globalThis.fetch = real }
})

test('a first run account says what it gives, not what is missing', async () => {
  const { ACCOUNTS } = await import('../accounts.ts')
  assert.deepEqual(ACCOUNTS.map(a => a.note), ['Message it in Slack. It answers in the same thread.', 'Message it on WhatsApp. It answers in the same chat.']);
});

test('a value changed back during setup is saved again', async () => {
  const { savedChanges } = await import('../first-run.ts')
  const kept = savedChanges({ name: 'kage', notifications: true })
  assert.deepEqual(kept.patch({ name: 'kage' }), {})
  kept.saved(kept.patch({ name: 'sol', notifications: false }))
  assert.deepEqual(kept.patch({ name: 'kage' }), { name: 'kage' })
  assert.deepEqual(kept.patch({ notifications: true }), { notifications: true })
})

test('finishing later keeps the first run for the next launch, and a run started from settings does not come back', async () => {
  const { afterSetup } = await import('../first-run.ts')
  assert.equal(afterSetup(undefined, true), 'resume')
  assert.equal(afterSetup(undefined, false), 'done')
  assert.equal(afterSetup('setup', true), 'forget')
  assert.equal(afterSetup('setup', false), 'done')
  assert.equal(afterSetup('preview', false), 'ignore')
  assert.equal(afterSetup('review', true), 'ignore')
})

test('a setup save waits for a hub that is starting, and gives up only after the wait', async () => {
  const { untilUp } = await import('../first-run.ts')
  let clock = 0, calls = 0
  const wait = { waitMs: 5000, pauseMs: 1000, now: () => clock, sleep: async (ms: number) => { clock += ms } }
  assert.equal(await untilUp(async () => ++calls, n => n < 3, wait), 3)
  calls = 0
  assert.equal(await untilUp(async () => ++calls, () => true, wait), 6)
  calls = 0
  assert.equal(await untilUp(async () => ++calls, () => false, wait), 1)
})

test('the first jobs are offered only in a chat that has never had a message', async () => {
  const { offersFirstJobs, FIRST_JOBS } = await import('../first-run.ts')
  const fresh = { loaded: true, messages: 0, earlier: false, offeredBefore: false, sending: false }
  assert.equal(offersFirstJobs(fresh), true)
  for (const used of [{ loaded: false }, { messages: 1 }, { earlier: true }, { offeredBefore: true }, { sending: true }]) assert.equal(offersFirstJobs({ ...fresh, ...used }), false, JSON.stringify(used))
  assert.equal(FIRST_JOBS.length, 3)
})
