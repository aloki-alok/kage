import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { classify } from '../gate.ts'
import { threadCardAnswer } from '../thread-answer.ts'
import { answerLines } from '../trust.ts'

type Said = 'yes' | 'no' | '-'
const CARD = 'aekbe', ids = { owner: 'U0TESTOWNR', bot: 'U0TESTBOT1', botDm: 'D0TESTDM1', name: 'Kage', teammates: ['U0TESTMATE'] }
const word = (behavior?: string): Said => behavior === 'allow' ? 'yes' : behavior === 'deny' ? 'no' : '-'
const underCard = (text: string): Said => {
  const t = classify({ user: ids.owner, channel: ids.botDm, ts: '2.2', thread_ts: '1.1', text, client_msg_id: 'typed' } as Parameters<typeof classify>[0], ids as Parameters<typeof classify>[1], CARD)
  return t.kind === 'verdict' ? word(t.behavior) : '-'
}
const inThread = (tagged: boolean) => (text: string): Said => word(threadCardAnswer([{ id: CARD, key: 'C0TEST:1.1' }], 'C0TEST', '1.1', text, tagged)?.behavior)
const saved = (text: string): Said => answerLines([{ who: 'U0TESTMATE', kind: 'prod-read', reach: 'db.example.test' }], text)[0]?.answer ?? '-'

const TABLE: [words: string[], card: Said, tagged: Said, untagged: Said, saved: Said][] = [
  [['yes', 'yep', 'yeah', 'yup', 'ok', 'sure', 'Yes.'], 'yes', 'yes', '-', 'yes'],
  [['lgtm', 'yes please', '👍', ':+1:', 'yes 👍🏽', 'proceed', 'ok kage'], 'yes', 'yes', '-', '-'],
  [[
    'ship it', 'yep, ship it', 'merge it', 'yes merge this', 'ok ship the pr', 'ok.\nmerge the pr', 'yes go ahead and run it', 'ok do that now',
    'ok thanks', 'ok, thank you kage', '👍 thanks', 'sure, thanks bro', 'ok cool', 'ok for now', 'yeah yeah',
  ], 'yes', '-', '-', '-'],
  [['go ahead', 'yes, go ahead', 'do it', 'run it', 'yep do it', 'yup do it', 'go for it'], 'yes', 'yes', 'yes', '-'],
  [['approved', 'approve'], 'yes', 'yes', 'yes', 'yes'],
  [['no', 'nope', 'nah', 'No.', 'no once', 'nope, once'], 'no', 'no', '-', 'no'],
  [['deny once'], 'no', 'no', '-', 'no'],
  [["don't", 'don’t', 'not now', 'no thanks'], 'no', 'no', '-', '-'],
  [["don't run it", 'don’t run it', "no, don't do it", "nah don't run it"], 'no', 'no', 'no', '-'],
  [['deny'], 'no', 'no', 'no', 'no'],
  [[
    'go ahead?', 'ok?', 'should we go ahead', 'go ahead if tests pass', 'yes but staging only', 'do it tomorrow', 'ship it after lunch', 'yep, first run the tests',
    'we need to do it', 'we need to go ahead with prod', 'ok makes sense', 'sounds good', 'go with the second', 'yes and also check the logs', "don't worry", "don't know", 'wait', 'hold on',
    'I would do it', 'run it by Sam', 'merge it into staging', 'what does it do?', '> yes', 'yep\nbut not on prod', '',
  ], '-', '-', '-', '-'],
]

describe('one reading of the owner\'s yes, whatever place it is written in (#850)', () => {
  for (const [all, card, tagged, untagged, kept] of TABLE) for (const text of all) test(JSON.stringify(text), () => {
    assert.deepEqual(
      { card: underCard(text), tagged: inThread(true)(text), untagged: inThread(false)(text), saved: saved(text) },
      { card, tagged, untagged, saved: kept },
    )
  })
})
