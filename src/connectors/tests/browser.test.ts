import { test } from 'node:test'
import assert from 'node:assert/strict'
import { connectBrowser } from '../browser.ts'

const TOKEN = 'test-token'
const auth = { authorization: `Bearer ${TOKEN}` }

async function hub(o: Partial<Parameters<typeof connectBrowser>[0]> = {}) {
  const b = connectBrowser({ token: TOKEN, port: 0, ...o })
  const port = await b.listening
  const url = `http://127.0.0.1:${port}`
  const next = (headers: Record<string, string> = auth) => fetch(`${url}/browser/next`, { headers })
  const result = (body: unknown) => fetch(`${url}/browser/result`, { method: 'POST', headers: auth, body: JSON.stringify(body) })
  return { b, url, next, result }
}

test('a call reaches the extension on its next poll, and its result comes back to the caller', async t => {
  const { b, next, result } = await hub()
  t.after(() => b.close())
  const poll = next()
  while (!b.connected()) await new Promise(r => setTimeout(r, 5))
  const answer = b.call('read', { tabId: 7 })
  const cmd = await (await poll).json() as { id: string; op: string; args: unknown }
  assert.equal(cmd.op, 'read')
  assert.deepEqual(cmd.args, { tabId: 7 })
  assert.equal((await result({ id: cmd.id, ok: true, data: { title: 'T' } })).status, 200)
  assert.deepEqual(await answer, { title: 'T' })
})

test('a command tells the extension the time the hub still waits, so both give up together (#528)', async t => {
  let clock = 1_000_000
  const { b, next } = await hub({ now: () => clock, callMs: 20_000, pollMs: 30 })
  t.after(() => b.close())
  await (await next()).body?.cancel().catch(() => {})
  const answer = b.call('tabs', {}).catch(() => {})
  clock += 5_000
  const cmd = await (await next()).json() as { ms?: unknown; until?: unknown }
  assert.equal(cmd.ms, 15_000)
  assert.equal(cmd.until, undefined)
  b.close(); await answer
})

test('a call made before the poll waits for it', async t => {
  const { b, next, result } = await hub({ pollMs: 30 })
  t.after(() => b.close())
  await (await next()).body?.cancel().catch(() => {})
  const refused = assert.rejects(b.call('tabs', {}), /no such tab/)
  const cmd = await (await next()).json() as { id: string }
  await result({ id: cmd.id, ok: false, error: 'no such tab' })
  await refused
})

test('a call with no extension connected fails at once and says how to connect it', async t => {
  const { b } = await hub()
  t.after(() => b.close())
  await assert.rejects(b.call('tabs', {}), /extension is not connected/)
})

test('a call the extension never answers times out', async t => {
  const { b, next } = await hub({ callMs: 50, pollMs: 30 })
  t.after(() => b.close())
  await (await next()).body?.cancel().catch(() => {})
  await assert.rejects(b.call('tabs', {}), /did not answer/)
})

test('an empty poll ends with 204 after its wait', async t => {
  const { b, next } = await hub({ pollMs: 30 })
  t.after(() => b.close())
  assert.equal((await next()).status, 204)
})

test('refuses without the token, and on any other path', async t => {
  const { b, url, next } = await hub()
  t.after(() => b.close())
  assert.equal((await next({ authorization: 'Bearer wrong' })).status, 401)
  assert.equal((await fetch(`${url}/browser/next`, { method: 'OPTIONS' })).status, 401)
  assert.equal((await fetch(`${url}/other`, { headers: auth })).status, 404)
})

test('a command whose poll died before the extension read it goes out again on the next poll', async t => {
  const { b, url, next, result } = await hub({ pollMs: 5000 })
  t.after(() => b.close())
  const ac = new AbortController()
  void fetch(`${url}/browser/next`, { headers: auth, signal: ac.signal }).catch(() => {})
  while (!b.connected()) await new Promise(r => setTimeout(r, 5))
  ac.abort()
  const answer = b.call('tabs', {})
  await new Promise(r => setTimeout(r, 50))
  const cmd = await (await next()).json() as { id: string; op: string }
  assert.equal(cmd.op, 'tabs')
  await result({ id: cmd.id, ok: true, data: [] })
  assert.deepEqual(await answer, [])
})

test('a result without the token gets 401, and one over the size cap gets 413, and neither settles a call', async t => {
  const { b, url, next } = await hub()
  t.after(() => b.close())
  const poll = next()
  while (!b.connected()) await new Promise(r => setTimeout(r, 5))
  let settled = false
  void b.call('read', { tabId: 1 }).then(() => { settled = true }, () => { settled = true })
  const cmd = await (await poll).json() as { id: string }
  const body = JSON.stringify({ id: cmd.id, ok: true, data: 'x' })
  assert.equal((await fetch(`${url}/browser/result`, { method: 'POST', body })).status, 401)
  const huge = JSON.stringify({ id: cmd.id, ok: true, data: 'x'.repeat(21_000_000) })
  const r = await fetch(`${url}/browser/result`, { method: 'POST', headers: auth, body: huge }).catch(() => undefined)
  assert.ok(!r || r.status === 413, String(r?.status))
  assert.equal(settled, false)
})

test('a call that timed out before any poll never reaches the extension later', async t => {
  const { b, next } = await hub({ callMs: 40, pollMs: 30 })
  t.after(() => b.close())
  await (await next()).body?.cancel().catch(() => {})
  await new Promise(r => setTimeout(r, 35))
  const late = b.call('tabs', {}).catch(e => e)
  await new Promise(r => setTimeout(r, 80))
  assert.match(String(await late), /did not answer/)
  const poll = await next()
  assert.equal(poll.status, 204)
})

test('only ok: true counts as success; any other ok is the error it carries', async t => {
  const { b, next, result } = await hub({ pollMs: 30 })
  t.after(() => b.close())
  await (await next()).body?.cancel().catch(() => {})
  const answer = assert.rejects(b.call('read', {}), /it broke/)
  const cmd = await (await next()).json() as { id: string }
  await result({ id: cmd.id, ok: 'yes', data: 'forged', error: 'it broke' })
  await answer
})

test('a step that reached Chrome and got no answer may have happened, and one that never left did not', async t => {
  const { b, next } = await hub({ callMs: 60, pollMs: 5000, staleMs: 5000 })
  t.after(() => b.close())
  const poll = next()
  while (!b.connected()) await new Promise(r => setTimeout(r, 5))
  const taken = b.call('click', { tabId: 1 }).catch(String), waiting = b.call('click', { tabId: 1 }).catch(String)
  await (await poll).json()
  assert.match(await taken as string, /may have happened/)
  assert.doesNotMatch(await waiting as string, /may have happened/)
})

test('the extension runs a step once, also when the hub sends it again after Chrome restarted, and looks as often as asked', async () => {
  const { firstTime } = await import(new URL('../../../extension/once.js', import.meta.url).href) as { firstTime: (store: unknown, cmd: { id: string; op: string }) => Promise<boolean> }
  const kept: Record<string, unknown> = {}
  const store = { get: async (d: object) => ({ ...d, ...structuredClone(kept) }), set: async (v: object) => void Object.assign(kept, structuredClone(v)) }
  const asked = async (id: string, op: string) => firstTime(store, { id, op })
  assert.deepEqual([await asked('a', 'press'), await asked('a', 'press'), await asked('b', 'press')], [true, false, true])
  assert.deepEqual([await asked('c', 'snapshot'), await asked('c', 'snapshot')], [true, true])
})
