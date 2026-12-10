import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeConnectors } from '../claude-connectors.ts'

const server = (name: string, status: string, tools: string[] = []) => ({ name, status, tools: tools.map(t => ({ name: t })) })
const store = () => { const m = new Map<string, unknown>(); return { load: (n: string) => m.get(n), save: (n: string, v: unknown) => void m.set(n, v) } }
const GMAIL = server('claude.ai Gmail', 'connected', ['search_threads', 'get_thread', 'create_draft'])
const CAL = server('claude.ai Google Calendar', 'connected', ['list_events', 'create_event'])

test('nothing is known before the first look, so both are off', () => {
  const c = claudeConnectors({ saved: store() })
  assert.deepEqual(c.facts(), { gmail: false, calendar: false })
  assert.deepEqual(c.tools(), [])
})

test('a look that sees connected Gmail and Calendar turns them on with read tools only', async () => {
  const c = claudeConnectors({ saved: store() })
  await c.seen([GMAIL, CAL, server('claude.ai Notion', 'connected', ['search'])])
  assert.deepEqual(c.facts(), { gmail: true, calendar: true })
  assert.deepEqual(c.tools(), ['mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Gmail__get_thread'])
})

test('a Gmail connector that needs sign-in is off', async () => {
  const c = claudeConnectors({ saved: store() })
  await c.seen([server('claude.ai Gmail', 'needs-auth')])
  assert.equal(c.facts().gmail, false)
})

test('what was seen survives a restart', async () => {
  const saved = store()
  await claudeConnectors({ saved }).seen([GMAIL])
  assert.equal(claudeConnectors({ saved }).facts().gmail, true)
})

test('a failed look keeps the last answer instead of flipping to off', async () => {
  const c = claudeConnectors({ saved: store(), look: async () => { throw new Error('down') } })
  await c.seen([GMAIL])
  await assert.rejects(c.job!.run(0))
  assert.equal(c.facts().gmail, true)
})

test('the job looks and records, and a pending server does not change the answer', async () => {
  let servers = [GMAIL]
  const c = claudeConnectors({ saved: store(), look: async () => servers })
  await c.job!.run(0)
  assert.equal(c.facts().gmail, true)
  servers = [server('claude.ai Gmail', 'pending')]
  await c.job!.run(0)
  assert.equal(c.facts().gmail, true)
})

test('without a way to look there is no job', () => {
  assert.equal(claudeConnectors({ saved: store() }).job, undefined)
})
