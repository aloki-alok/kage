import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mailOutage } from '../email-outage.ts'

const refused = Object.assign(new Error('User is not authorized'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } })
const offline = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND', $metadata: { attempts: 3 } })

function setup() {
  const told: string[] = [], store = new Map<string, unknown>()
  const saved = { load: (k: string) => store.get(k) ?? undefined, save: (k: string, v: unknown) => void store.set(k, v) }
  const start = () => mailOutage({ saved, notify: text => { told.push(text) } })
  const times = (o: ReturnType<typeof start>, n: number, e: Error) => { for (let i = 0; i < n; i++) o.failed(e) }
  return { told, start, times }
}

test('a mailbox that keeps refusing Kage is told once, also over a restart, and again when it works', () => {
  const s = setup(), o = s.start()
  s.times(o, 19, refused)
  assert.deepEqual(s.told, [])
  s.times(o, 30, refused)
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /AccessDenied/)
  const next = s.start()
  s.times(next, 30, refused)
  assert.equal(s.told.length, 1)
  next.works()
  next.works()
  assert.equal(s.told.length, 2)
  assert.match(s.told[1]!, /read mail again/)
})

test('a lost network is not told, and neither is a refusal that ends soon', () => {
  const s = setup(), o = s.start()
  s.times(o, 200, offline)
  s.times(o, 19, refused)
  o.works()
  s.times(o, 19, refused)
  o.works()
  assert.deepEqual(s.told, [])
})

test('keys that are missing on this computer count as a refusal', () => {
  const s = setup()
  s.times(s.start(), 20, Object.assign(new Error('Could not load credentials'), { name: 'CredentialsProviderError' }))
  assert.equal(s.told.length, 1)
})
