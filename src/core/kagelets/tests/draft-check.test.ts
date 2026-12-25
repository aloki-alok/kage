import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkDraft } from '../draft-check.ts'

const given = { job: 'Draft the reply. Never name a server.', notes: [{ file: 'facts.md', text: 'Refunds take 5 days.' }], work: 'answer the refund mail by email', draft: 'Your refund takes 5 days.' }
const answering = (out: string) => {
  const asked: { system: string; prompt: string }[] = []
  return { asked, ask: async (a: { system: string; prompt: string }) => { asked.push(a); return out } }
}

test('the checker reads the job, the notes, the handed work and the draft, and a clean draft gets no line', async () => {
  const t = answering('SEND')
  assert.equal(await checkDraft(given, t.ask), '')
  for (const part of [/Never name a server/, /Refunds take 5 days/, /answer the refund mail/, /Your refund takes 5 days/]) assert.match(t.asked[0]!.prompt, part)
})

test('what looks internal is named on one plain line, with no channel ping and no endless text', async () => {
  const line = await checkDraft(given, answering('HOLD: server name db-7; <!channel> a price of $40\nmore words').ask)
  assert.match(line, /^Draft check: read this before you use it: .*server name db-7; .*\$40$/)
  assert.doesNotMatch(line, /<!|more words|\n/)
  assert.ok((await checkDraft(given, answering(`HOLD: ${'x'.repeat(2000)}`).ask)).length < 500)
})

test('a check that fails, times out or answers nonsense says it could not run', async () => {
  for (const ask of [answering('').ask, answering('I think it is fine').ask, answering('HOLD:').ask, async () => { throw new Error('claude exited 143') }])
    assert.match(await checkDraft(given, ask), /^Draft check: it could not run/)
})

test('a draft that holds a key is flagged by code alone: the key goes to no model and is not repeated', async () => {
  const t = answering('SEND'), key = `AKIA${'A'.repeat(16)}`
  const line = await checkDraft({ ...given, draft: `use ${key}` }, t.ask)
  assert.match(line, /^Draft check: it looks like it holds a key or secret/)
  assert.equal(t.asked.length, 0)
  assert.ok(!line.includes(key))
})
