import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { cardInThread, cardLine, threadCardAnswer, threadVerdicts } from '../thread-answer.ts'

const card = (id: string, key: string) => ({ id, key })
const one = [card('abcde', 'CTEST1:1.1')]

describe('the owner answers a card by writing in the thread it came from', () => {
  test('a yes that names the step allows the one open card of that thread', () => {
    for (const text of ['go ahead', 'Go ahead.', 'yes, do it', 'ok run it', 'yep go ahead please', 'Approved!', 'approve', 'do it kage']) {
      assert.deepEqual(threadCardAnswer(one, 'CTEST1', '1.1', text), { id: 'abcde', behavior: 'allow' }, text)
    }
  })

  test('a no that names the step denies it', () => {
    for (const text of ["don't run it", 'No, do not run it.', 'deny', "no, don't do it"]) {
      assert.deepEqual(threadCardAnswer(one, 'CTEST1', '1.1', text), { id: 'abcde', behavior: 'deny' }, text)
    }
  })

  test('always allows it and keeps the yes', () => {
    assert.deepEqual(threadCardAnswer(one, 'CTEST1', '1.1', 'always'), { id: 'abcde', behavior: 'allow', always: true })
  })

  test('words that talk to the teammate or hedge answer nothing', () => {
    for (const text of ['yes', 'ok', 'sure', 'no', 'nope', 'ok thanks', 'yes thanks', 'lgtm', 'ship it', 'stop', 'hold', 'cancel', "don't", 'ok I will look later', 'yes but wait for CI', 'go ahead and check with Sam first', 'sounds good to me?', 'yes?', 'looks fine', 'no idea', 'ok `rm -rf /`', 'yes <@UTEST2>']) {
      assert.equal(threadCardAnswer(one, 'CTEST1', '1.1', text), undefined, text)
    }
  })

  test('a card from another thread, a side lane, or two open cards in the thread answer nothing', () => {
    assert.equal(threadCardAnswer([card('a', 'CTEST1:2.2')], 'CTEST1', '1.1', 'yes'), undefined)
    assert.equal(threadCardAnswer([card('a', 'CTEST1:1.1#side-kagelet-x')], 'CTEST1', '1.1', 'yes'), undefined)
    assert.equal(threadCardAnswer([card('a', 'CTEST1:1.1'), card('b', 'CTEST1:1.1')], 'CTEST1', '1.1', 'yes'), undefined)
  })

  test("an agent's session in the same thread is not the thread's own session", () => {
    assert.equal(threadCardAnswer([card('a', 'agent-x/CTEST1:1.1')], 'CTEST1', '1.1', 'yes'), undefined)
  })

  test('the hub answers the matching card through the owner verdict, and reports nothing when the verdict finds no waiting card', () => {
    const calls: unknown[][] = []
    const answer = threadVerdicts({ cards: () => [card('abcde', 'CTEST1:1.1')], asked: () => false, verdict: (...a) => { calls.push(a); return a[0] === 'abcde' } })
    assert.equal(answer('CTEST1', '9.9', 'yes', true), undefined)
    assert.equal(answer('CTEST1', '1.1', 'go ahead'), 'allow')
    assert.equal(answer('CTEST1', '1.1', 'always'), 'allow')
    assert.equal(answer('CTEST1', '9.9', 'go ahead'), undefined)
    assert.deepEqual(calls, [['abcde', 'allow', undefined], ['abcde', 'allow', true]])
    assert.equal(threadVerdicts({ cards: () => [card('gone', 'CTEST1:1.1')], asked: () => false, verdict: () => false })('CTEST1', '1.1', 'go ahead'), undefined)
  })

  test("while Kage's own question waits on the owner in that thread, his words there answer no card, tagged or not", () => {
    const answer = threadVerdicts({ cards: () => [card('abcde', 'CTEST1:1.1')], asked: t => t === 'CTEST1:1.1', verdict: () => assert.fail('no card is answered') })
    assert.equal(answer('CTEST1', '1.1', 'yes', true), undefined)
    assert.equal(answer('CTEST1', '1.1', 'go ahead'), undefined)
  })
})

describe('a tagged answer to Kage in the thread', () => {
  test('a bare yes, ok, lgtm or no counts when the owner tagged Kage, because it is said to Kage', () => {
    for (const text of ['yes', 'ok', 'lgtm', 'Yes.', 'sure', 'go ahead']) assert.deepEqual(threadCardAnswer(one, 'CTEST1', '1.1', text, true), { id: 'abcde', behavior: 'allow' }, text)
    for (const text of ['no', 'nope', 'deny']) assert.deepEqual(threadCardAnswer(one, 'CTEST1', '1.1', text, true), { id: 'abcde', behavior: 'deny' }, text)
  })
  test('anything longer stays a task, so a second request is never swallowed', () => {
    for (const text of ['yes and also check the logs', 'ok but first rebase', 'no, use the staging db instead', 'what does it do?']) assert.equal(threadCardAnswer(one, 'CTEST1', '1.1', text, true), undefined, text)
  })
})

describe('a card also shows in the thread when the owner is in it', () => {
  test("a teammate's turn in a thread the owner wrote in gets the line, in that thread", () => {
    assert.deepEqual(cardInThread({ key: 'CTEST1:1.1', ownerThread: true, sender: 'teammate' }), { channel: 'CTEST1', thread_ts: '1.1' })
    assert.deepEqual(cardInThread({ key: 'CTEST1:1.1', ownerThread: true, sender: 'trusted' }), { channel: 'CTEST1', thread_ts: '1.1' })
  })
  test("the owner's own turn, a thread he never wrote in, a side lane, an agent's session or a non-Slack key get none", () => {
    for (const o of [
      { key: 'CTEST1:1.1', ownerThread: true, sender: 'owner' },
      { key: 'CTEST1:1.1', ownerThread: false, sender: 'teammate' },
      { key: 'CTEST1:1.1#side-x', ownerThread: true, sender: 'teammate' },
      { key: 'agent-x/CTEST1:1.1', ownerThread: true, sender: 'teammate' },
      { key: 'email:abc', ownerThread: true, sender: 'teammate' },
    ] as const) assert.equal(cardInThread(o), undefined, o.key)
  })
  test('the line names the tool and how to answer here, and carries none of the preview', () => {
    const line = cardLine('mcp__github__create_pull_request')
    assert.match(line, /github create pull request/)
    assert.match(line, /go ahead/)
    assert.match(line, /don't run it/)
  })
})
