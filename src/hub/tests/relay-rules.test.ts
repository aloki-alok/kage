import { test } from 'node:test'
import assert from 'node:assert/strict'
import { relayRules } from '../relay-rules.ts'

function rules(o: { typedHere?: boolean; ownerOnly?: boolean; ownerTurn?: boolean; running?: boolean; answering?: boolean } = {}) {
  const asked: string[] = []
  const r = relayRules({
    answering: () => o.answering ?? false,
    ownerOnly: () => o.ownerOnly ?? true,
    turns: () => o.running === false ? undefined : { computerTurn: () => o.typedHere ? 'turn-c' : undefined, ownerTurn: () => o.ownerTurn ?? false, turnOf: () => 'turn-1' },
    steps: { allow: async key => { asked.push(key); return { ok: true } }, passOf: () => 'pass-1' },
  })
  return { ...r, asked }
}

test('a chat in the app reaches servers only while the owner types on the computer', () => {
  assert.equal(rules({ typedHere: true }).trusted('mac:a1'), true)
  assert.equal(rules({ typedHere: false, ownerOnly: true, ownerTurn: true }).trusted('mac:a1'), false)
  assert.equal(rules({ running: false }).trusted('mac:a1'), false)
})

test('an app chat never falls back to a cleared step, and its refusal says what to do', async () => {
  const r = rules()
  const said = await r.clear('mac:a1')
  assert.equal(said.ok, false)
  assert.match('why' in said ? said.why : '', /start a new chat in the app on the computer/)
  assert.deepEqual(r.asked, [])
})

test('a tunnel from an app chat ends with its turn, and as soon as something from elsewhere joins', () => {
  assert.equal(rules({ typedHere: true }).turnOf('mac:a1'), 'turn-c')
  assert.equal(rules({ typedHere: false, ownerTurn: true }).turnOf('mac:a1'), undefined)
})

test('Slack threads keep their rules', async () => {
  assert.equal(rules({ ownerOnly: true }).trusted('C1:1.1'), true)
  assert.equal(rules({ ownerOnly: false, ownerTurn: true }).trusted('C1:1.1'), true)
  assert.equal(rules({ ownerOnly: false }).trusted('C1:1.1'), false)
  assert.equal(rules({ ownerOnly: true }).turnOf('C1:1.1'), undefined)
  assert.equal(rules({ ownerOnly: false, ownerTurn: true }).turnOf('C1:1.1'), 'turn-1')
  assert.equal(rules({ ownerOnly: false }).turnOf('C1:1.1'), 'pass-1')
  const r = rules({ ownerOnly: false })
  assert.deepEqual(await r.clear('C1:1.1'), { ok: true })
  assert.deepEqual(r.asked, ['C1:1.1'])
})

test('a turn that reads a kagelet\'s handed result reaches no server, by trust, by a tunnel or by a cleared step', async () => {
  for (const key of ['C1:1.1', 'mac:a1']) {
    const r = rules({ answering: true, typedHere: true, ownerOnly: true, ownerTurn: true })
    assert.equal(r.trusted(key), false)
    assert.equal(r.turnOf(key), undefined)
    const said = await r.clear(key)
    assert.match('why' in said ? said.why : '', /kagelet/)
    assert.deepEqual(r.asked, [])
  }
})
