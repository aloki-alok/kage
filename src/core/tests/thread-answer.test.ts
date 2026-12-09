import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { threadCardAnswer, threadVerdicts } from '../thread-answer.ts'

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
    const answer = threadVerdicts(() => [card('abcde', 'CTEST1:1.1')], (...a) => { calls.push(a); return a[0] === 'abcde' })
    assert.equal(answer('CTEST1', '1.1', 'go ahead'), 'allow')
    assert.equal(answer('CTEST1', '1.1', 'always'), 'allow')
    assert.equal(answer('CTEST1', '9.9', 'go ahead'), undefined)
    assert.deepEqual(calls, [['abcde', 'allow', undefined], ['abcde', 'allow', true]])
    assert.equal(threadVerdicts(() => [card('gone', 'CTEST1:1.1')], () => false)('CTEST1', '1.1', 'go ahead'), undefined)
  })
})
