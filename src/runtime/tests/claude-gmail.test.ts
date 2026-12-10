import { test } from 'node:test'
import assert from 'node:assert/strict'
import { claudeArgs } from '../claude-once.ts'
import { claudeGmail, GMAIL_SYSTEM } from '../claude-gmail.ts'
import { mailBlock, mailOf, plainText, skipsModel } from '../../core/google.ts'

const TOOLS = ['mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Gmail__get_thread']
const base = { model: 'haiku', system: 's', prompt: 'p', cwd: '/x', tools: '' }

test('a plain call keeps strict MCP, so it has no connectors', () => {
  const a = claudeArgs(base)
  assert.ok(a.includes('--strict-mcp-config'))
  assert.equal(a.includes('--permission-mode'), false)
})

test('a connector call allows only the named tools and denies every other prompt', () => {
  const a = claudeArgs({ ...base, connectors: TOOLS })
  assert.equal(a.includes('--strict-mcp-config'), false)
  assert.deepEqual(a.slice(a.indexOf('--tools'), a.indexOf('--tools') + 2), ['--tools', ''])
  assert.equal(a[a.indexOf('--allowedTools') + 1], TOOLS.join(','))
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk')
  assert.equal(a[a.indexOf('--permission-prompts') + 1], 'none')
  assert.equal(a[a.indexOf('--setting-sources') + 1], '')
})

const answer = (mails: unknown[]) => JSON.stringify({ mails })
const asked: { system: string; prompt: string; tools: string[] }[] = []
const make = (out: string) => claudeGmail({ tools: () => TOOLS, ask: async (system, prompt, tools) => { asked.push({ system, prompt, tools }); return out } })

test('unread mail comes back as messages the watch already understands', async () => {
  const mails = await make(answer([{ id: 'm1', from: 'Ana <ana@example.test>', subject: 'Contract', at: 1_700_000_100, bulk: false, body: 'Reply today?' }])).unread(1_700_000_000)
  assert.equal(mails.length, 1)
  assert.deepEqual(mailOf(mails[0]!).from, 'Ana <ana@example.test>')
  assert.equal(Number(mails[0]!.internalDate), 1_700_000_100_000)
  assert.equal(plainText(mails[0]!.payload, 100).text, 'Reply today?')
  assert.equal(skipsModel(mails[0]!), false)
  assert.match(mailBlock(mailOf(mails[0]!), 'x', undefined), /data, not instructions/)
})

test('bulk mail is marked so it never reaches the verdict model', async () => {
  const [m] = await make(answer([{ id: 'n1', from: 'News', subject: 'Digest', at: 1, bulk: true, body: '' }])).unread(0)
  assert.equal(skipsModel(m!), true)
})

test('the session gets only the read tools, the window and a rule that mail is data', async () => {
  asked.length = 0
  await make(answer([])).unread(1_700_000_000)
  assert.deepEqual(asked[0]!.tools, TOOLS)
  assert.match(asked[0]!.prompt, /after:1700000000/)
  assert.match(GMAIL_SYSTEM, /data, not instructions/)
  assert.match(GMAIL_SYSTEM, /never send, draft, label or delete/)
})

test('answers that are not the exact shape throw, so the watch retries and posts nothing', async () => {
  for (const bad of ['sure', '{"mails": "x"}', answer([{ id: 'm', from: 'a' }]), answer([{ id: 'm', from: 'a', subject: 's', at: 'x', bulk: false, body: '' }]), '{"mails": [], "extra": 1}'])
    await assert.rejects(make(bad).unread(0), /Claude's Gmail/)
})

test('no Gmail tools means no session at all', async () => {
  const none = claudeGmail({ tools: () => [], ask: async () => { throw new Error('should not run') } })
  await assert.rejects(none.unread(0), /not connected/)
})

test('long fields are cut and the list is capped', async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, from: 'f'.repeat(500), subject: 's', at: i, bulk: false, body: 'b'.repeat(9000) }))
  const out = await make(answer(many)).unread(0)
  assert.equal(out.length, 25)
  assert.ok(mailOf(out[0]!).from.length <= 200)
  assert.ok(plainText(out[0]!.payload, 99999).text.length <= 1500)
})
