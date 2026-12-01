import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { bridgeCalls } from '../mcp.ts'

type Call = { url: string; method: string; auth: string; body?: unknown }

function fakeFetch(reply: unknown, status = 200) {
  const calls: Call[] = []
  const f = async (url: string | URL | Request, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    calls.push({ url: String(url), method: init?.method ?? 'GET', auth: headers.get('authorization') ?? '', ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) })
    return new Response(JSON.stringify(reply), { status })
  }
  return { calls, f: f as typeof fetch }
}

describe('the Kage side of the metabot bridge', () => {
  test('waiting_chats reads the waiting chats with the bridge token', async () => {
    const { calls, f } = fakeFetch({ system: 'rules', chats: [{ thread: 'T1', lines: [{ who: 'lead', text: 'hi' }] }] })
    const b = bridgeCalls('https://gtm.example.com/metabot/', 'tok', f)
    assert.deepEqual(JSON.parse(await b.waiting()), { system: 'rules', chats: [{ thread: 'T1', lines: [{ who: 'lead', text: 'hi' }] }] })
    assert.deepEqual(calls, [{ url: 'https://gtm.example.com/metabot/bridge/waiting', method: 'GET', auth: 'Bearer tok' }])
  })

  test('answer_chat posts one answer and returns the outcome', async () => {
    const { calls, f } = fakeFetch({ outcome: 'sent' })
    const b = bridgeCalls('https://gtm.example.com/metabot', 'tok', f)
    const answer = { reply: 'Hi Deepak, yes, I am here!', label: 'needs_info' as const, lead: {} }
    assert.equal(await b.answer('T1', answer), 'sent')
    assert.deepEqual(calls, [{ url: 'https://gtm.example.com/metabot/bridge/answer', method: 'POST', auth: 'Bearer tok', body: { thread: 'T1', answer } }])
  })

  test('a refused call says what failed instead of pretending it worked', async () => {
    const { f } = fakeFetch({}, 401)
    await assert.rejects(bridgeCalls('https://gtm.example.com/metabot', 'bad', f).waiting(), /metabot answered 401/)
  })
})
