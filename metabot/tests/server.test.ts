import { after, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pruneMissed, threadQueue, webhook } from '../server.ts'
import type { MetaEvent } from '../meta.ts'

async function up(got: MetaEvent[][]): Promise<{ url: string; server: Server }> {
  const server = createServer(webhook({ verifyToken: 'vt', appSecret: 'app-secret', onEvents: e => got.push(e) }))
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server }
}
const sign = (b: string) => `sha256=${createHmac('sha256', 'app-secret').update(b).digest('hex')}`
const body = JSON.stringify({ object: 'page', entry: [{ id: 'P1', messaging: [{ sender: { id: 'U1' }, recipient: { id: 'P1' }, timestamp: 1, message: { mid: 'm1', text: 'hi' } }] }] })

describe('the webhook', () => {
  test("Meta's handshake answers only the right verify token", async () => {
    const { url, server } = await up([])
    const ok = await fetch(`${url}/webhook?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=123`)
    assert.equal(ok.status, 200)
    assert.equal(await ok.text(), '123')
    assert.equal((await fetch(`${url}/webhook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=123`)).status, 403)
    server.close()
  })

  test('only a body signed with the app secret is read', async () => {
    const got: MetaEvent[][] = []
    const { url, server } = await up(got)
    const post = (sig?: string) => fetch(`${url}/webhook`, { method: 'POST', body, headers: sig ? { 'x-hub-signature-256': sig } : {} })
    assert.equal((await post()).status, 401)
    assert.equal((await post('sha256=00')).status, 401)
    assert.equal((await post(sign(body + ' '))).status, 401)
    assert.equal(got.length, 0)
    assert.equal((await post(sign(body))).status, 200)
    assert.equal(got.length, 1)
    assert.equal(got[0]![0]!.kind === 'message' && got[0]![0]!.text, 'hi')
    server.close()
  })

  test('other paths and methods are refused', async () => {
    const { url, server } = await up([])
    assert.equal((await fetch(`${url}/other`)).status, 404)
    assert.equal((await fetch(`${url}/webhook`, { method: 'PUT' })).status, 405)
    assert.equal((await fetch(`${url}/health`)).status, 200)
    server.close()
  })
})

describe('the missed questions file', () => {
  test('keeps the question text only as long as the chat lines', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'metabot-')), 'missed.jsonl')
    const line = (at: string, question: string) => `${JSON.stringify({ at, question })}\n`
    writeFileSync(file, line('2026-10-01T00:00:00.000Z', 'old') + '{"at":"2026-11-19T0\n' + line('2026-11-19T00:00:00.000Z', 'new'))
    pruneMissed(file, Date.parse('2026-11-01T00:00:00.000Z'))
    assert.equal(readFileSync(file, 'utf8'), line('2026-11-19T00:00:00.000Z', 'new'))
    assert.equal(statSync(file).mode & 0o777, 0o600)
  })

  test('a missing file is fine', () => {
    pruneMissed(join(mkdtempSync(join(tmpdir(), 'metabot-')), 'missed.jsonl'), Date.now())
  })
})

describe('the thread queue', () => {
  const ev = (id: string, user = 'U1'): MetaEvent => ({ kind: 'message', channel: 'messenger', pageId: 'P1', user, id, text: id, at: 1 })

  test('answers a burst once, after the last message, and keeps other threads apart', async () => {
    const runs: string[] = [], waits: number[] = []
    let clock = 0
    const push = threadQueue({
      settleMs: 10_000, now: () => clock, log: () => {},
      wait: async ms => { waits.push(ms) },
      run: async (e, superseded) => { runs.push(`${e.id}:${superseded ? 'saved' : 'answered'}`); return 'ok' },
    })
    push([ev('form'), ev('other', 'U2')])
    clock = 4_000
    push([ev('anyone there?')])
    await new Promise(r => setTimeout(r, 20))
    assert.deepEqual(runs.sort(), ['anyone there?:answered', 'form:saved', 'other:answered'])
    assert.deepEqual(waits.sort((a, b) => a - b), [6_000, 6_000, 10_000])
  })

  test("a person's inbox reply during the wait is handled before the waiting lead message", async () => {
    const runs: string[] = []
    let release!: () => void
    const push = threadQueue({
      settleMs: 10_000, now: () => 0, log: () => {},
      wait: () => new Promise<void>(r => { release = r }),
      run: async e => { runs.push(e.id); return 'ok' },
    })
    push([ev('lead')])
    await new Promise(r => setTimeout(r, 5))
    push([{ kind: 'echo', channel: 'messenger', pageId: 'P1', user: 'U1', id: 'inbox', appId: 'INBOX', at: 1 }])
    await new Promise(r => setTimeout(r, 5))
    release()
    await new Promise(r => setTimeout(r, 5))
    assert.deepEqual(runs, ['inbox', 'lead'])
  })
})

describe('the Kage bridge', () => {
  const open: Server[] = []
  after(() => { for (const s of open) { s.closeAllConnections(); s.close() } })
  async function bridged(token: string, waiting: unknown[] = []) {
    const answers: unknown[] = []
    const server = createServer(webhook({ verifyToken: 'vt', appSecret: 'app-secret', onEvents: () => {},
      bridge: { token, waiting: () => ({ system: 'rules', chats: waiting }), answer: async (thread, answer) => { answers.push({ thread, answer }); return 'sent' } } }))
    open.push(server)
    await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server, answers }
  }
  const auth = { authorization: 'Bearer bridge-token' }

  test('every bridge path needs the bridge token, and is off without one', async () => {
    const on = await bridged('bridge-token')
    for (const path of ['/bridge/wake', '/bridge/waiting']) {
      assert.equal((await fetch(`${on.url}${path}`)).status, 401)
      assert.equal((await fetch(`${on.url}${path}`, { headers: { authorization: 'Bearer nope' } })).status, 401)
    }
    assert.equal((await fetch(`${on.url}/bridge/answer`, { method: 'POST', body: '{}' })).status, 401)
    on.server.close()
    const off = await bridged('')
    assert.equal((await fetch(`${off.url}/bridge/wake`, { headers: { authorization: 'Bearer ' } })).status, 404)
    off.server.close()
  })

  test('wake asks Kage to wake only when a chat waits, in the tripwire shape', async () => {
    const idle = await bridged('bridge-token')
    assert.deepEqual(await (await fetch(`${idle.url}/bridge/wake`, { headers: auth })).json(), { wake: false, context: { waiting: 0 } })
    idle.server.close()
    const busy = await bridged('bridge-token', [{ thread: 'T1' }, { thread: 'T2' }])
    assert.deepEqual(await (await fetch(`${busy.url}/bridge/wake`, { headers: auth })).json(), { wake: true, context: { waiting: 2 } })
    assert.deepEqual(await (await fetch(`${busy.url}/bridge/waiting`, { headers: auth })).json(), { system: 'rules', chats: [{ thread: 'T1' }, { thread: 'T2' }] })
    busy.server.close()
  })

  test('an answer reaches the bot with its thread and comes back with the outcome', async () => {
    const b = await bridged('bridge-token')
    const res = await fetch(`${b.url}/bridge/answer`, { method: 'POST', headers: auth, body: JSON.stringify({ thread: 'T1', answer: { reply: 'Hi!' } }) })
    assert.deepEqual(await res.json(), { outcome: 'sent' })
    assert.deepEqual(b.answers, [{ thread: 'T1', answer: { reply: 'Hi!' } }])
    assert.equal((await fetch(`${b.url}/bridge/answer`, { method: 'POST', headers: auth, body: 'not json' })).status, 400)
    b.server.close()
  })
})
