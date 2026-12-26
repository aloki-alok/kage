import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SQSClient, ReceiveMessageCommand } from '@aws-sdk/client-sqs'
import type { Mail } from '../email.ts'
import { mailOutage } from '../email-outage.ts'

const refused = Object.assign(new Error('User is not authorized'), { name: 'AccessDenied', $metadata: { httpStatusCode: 403 } })
const offline = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND', $metadata: { attempts: 3 } })

function setup() {
  const told: string[] = [], store = new Map<string, unknown>()
  const saved = { load: (k: string) => store.get(k) ?? undefined, save: (k: string, v: unknown) => void store.set(k, v) }
  const start = (mail: Mail = { accessKeyId: 'test', secretAccessKey: 'test' }) => mailOutage({ mail, saved, notify: text => { told.push(text) } })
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

test('an outage at AWS or too many requests is not told as a refusal', () => {
  const s = setup(), o = s.start()
  const answer = (name: string, httpStatusCode: number, more = {}) => Object.assign(new Error(name), { name, $metadata: { httpStatusCode }, ...more })
  s.times(o, 30, answer('InternalError', 500))
  s.times(o, 30, answer('ServiceUnavailable', 503))
  s.times(o, 30, answer('RequestThrottled', 403))
  s.times(o, 30, answer('TooManyRequests', 429, { $retryable: { throttling: true } }))
  assert.deepEqual(s.told, [])
})

test('keys that are missing on this computer are told, with the error the real client gives', async () => {
  const s = setup(), keys = { accessKeyId: undefined, secretAccessKey: undefined } as never
  const e = await new SQSClient({ region: 'us-west-1', credentials: keys }).send(new ReceiveMessageCommand({ QueueUrl: 'https://sqs.test.invalid/q' })).then(() => assert.fail('it sent'), (x: Error) => x)
  s.times(s.start({}), 20, e)
  assert.equal(s.told.length, 1)
  assert.match(s.told[0]!, /no AWS keys/)
})
