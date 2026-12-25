import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { messageSearch } from '../message-search.ts'

const KEY = 'a1'.repeat(32)
const at = (m: number) => new Date(Date.UTC(2026, 0, 1, 10, m)).toISOString()
const asked = (m: number, text: string) => JSON.stringify({ type: 'user', timestamp: at(m), message: { content: `Task from the owner: ${text}` } })
const replied = (m: number, text: string, id = `t${m}`) => JSON.stringify({ type: 'assistant', timestamp: at(m), message: { content: [{ type: 'tool_use', id, name: 'mcp__kage__reply', input: { text } }] } })
const refused = (m: number, id: string) => JSON.stringify({ type: 'user', timestamp: at(m), message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true, content: 'no' }] } })
const stepped = (m: number, command: string) => JSON.stringify({ type: 'assistant', timestamp: at(m), message: { content: [{ type: 'tool_use', id: `s${m}`, name: 'Bash', input: { command } }] } })

function setup(files: Record<string, string[]>, ids: Record<string, string>, extra: { secrets?: object; budgetMs?: number; now?: () => number } = {}) {
  const project = mkdtempSync(join(tmpdir(), 'kage-find-'))
  for (const [id, lines] of Object.entries(files)) writeFileSync(join(project, `${id}.jsonl`), lines.join('\n') + '\n')
  const find = messageSearch({ project, keys: () => Object.keys(ids), idOf: k => ids[k], ownerKey: KEY, secrets: extra.secrets ?? {}, ...extra })
  return { project, find }
}

test('finds every word in what was asked and what Kage replied, newest first, and never in tool steps', async () => {
  const { find } = setup({
    a: [asked(1, 'why did the invoice export fail'), stepped(2, 'grep invoice export'), replied(3, 'The export of each invoice timed out.')],
    b: [asked(5, 'nothing about money')],
  }, { 'mac:a': 'a', 'mac:b': 'b' })
  const found = await find('Export INVOICE')
  assert.deepEqual(found.hits.map(h => [h.key, h.from, h.at]), [['mac:a', 'kage', Date.parse(at(3))], ['mac:a', 'you', Date.parse(at(1))]])
  assert.equal(found.hits[0]!.session, 'a')
  assert.equal(found.more, false)
})

test('a chat rotated to a new session is searched through the sessions before it', async () => {
  const project = mkdtempSync(join(tmpdir(), 'kage-find-'))
  writeFileSync(join(project, 'old.jsonl'), asked(1, 'the harbour plan') + '\n')
  writeFileSync(join(project, 'new.jsonl'), JSON.stringify({ type: 'user', isMeta: true, message: { content: `This thread grew long, so the transcript is ${join(project, 'old.jsonl')}: read it` } }) + '\n' + asked(9, 'carry on') + '\n')
  const find = messageSearch({ project, keys: () => ['mac:a'], idOf: () => 'new', ownerKey: KEY, secrets: {} })
  assert.deepEqual((await find('harbour')).hits.map(h => h.session), ['old'])
})

test('a secret is masked before matching, so a search never confirms or shows it', async () => {
  const secret = 'hunter2hunter2hunter2'
  const { find } = setup({ a: [asked(1, `the password is ${secret} for the box`)] }, { 'mac:a': 'a' }, { secrets: { wa: secret } })
  assert.deepEqual((await find(secret)).hits, [])
  assert.deepEqual((await find('hunter2')).hits, [])
  assert.match((await find('password box')).hits[0]!.text, /\[secret\]/)
})

test('a reply that was refused is not a message, and a thread no longer saved is not searched', async () => {
  const { find } = setup({ a: [replied(1, 'the quarterly totals', 'x1'), refused(2, 'x1')], gone: [asked(1, 'quarterly totals')] }, { 'mac:a': 'a' })
  assert.deepEqual((await find('quarterly')).hits, [])
})

test('many matches stop at five per chat and say there is more; one letter finds nothing', async () => {
  const { find } = setup({ a: Array.from({ length: 12 }, (_, i) => asked(i, `deploy number ${i}`)) }, { 'mac:a': 'a' })
  const found = await find('deploy')
  assert.equal(found.hits.length, 5)
  assert.equal(found.more, true)
  assert.match(found.hits[0]!.text, /number 11/)
  assert.deepEqual((await find('d')).hits, [])
})

test('a long message is cut around the first word found, and a quote or a name in another script matches', async () => {
  const { find } = setup({ a: [asked(1, `${'filler '.repeat(60)}then say "ship it" to प्रिया`)] }, { 'mac:a': 'a' })
  const [hit] = (await find('"ship प्रिया')).hits
  assert.ok(hit!.text.startsWith('…'))
  assert.ok(hit!.text.length <= 170)
  assert.match(hit!.text, /"ship it"/)
})

test('a search out of time returns what it has and says it did not read everything', async () => {
  let clock = 0
  const { find, project } = setup({ a: [asked(1, 'walnut')], b: [asked(2, 'walnut')] }, { 'mac:a': 'a', 'mac:b': 'b' }, { budgetMs: 10, now: () => clock += 8 })
  const found = await find('walnut')
  assert.equal(found.partial, true)
  assert.ok(found.hits.length < 2)
  rmSync(project, { recursive: true })
})
