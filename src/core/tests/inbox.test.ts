import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { inboxCommand, inboxItems, inboxNote, inboxPick } from '../inbox.ts'

const row = (...c: string[]) => c.join('\t')
const open = (when: string, thread: string, what: string, draft = '') => row(when, 'open', thread, `https://x.invalid/${thread}`, what, '', '', '', '', draft)
const waiting = [
  open('2026-12-07T10:00:00.000Z', 'C1:1.1', 'Which region for the bucket?'),
  open('2026-12-08T10:00:00.000Z', 'C1:2.2', 'Sam asks if the demo can move to Friday', 'Friday works for Ryu if the build is green by Thursday.'),
  open('2026-12-08T11:00:00.000Z', 'C1:3.3', 'Old question'),
  row('2026-12-08T12:00:00.000Z', 'answered', 'C1:3.3', '', ''),
].join('\n')

describe('the inbox lists what waits on the owner, with Kage\'s draft', () => {
  test('every open item, newest first, keeps its draft; answered ones are gone', () => {
    assert.deepEqual(inboxItems(waiting).map(i => [i.thread, i.draft]), [['C1:2.2', 'Friday works for Ryu if the build is green by Thursday.'], ['C1:1.1', '']])
  })

  test('the note numbers each item, shows a draft under it, and says how to send or skip', () => {
    const text = inboxNote(inboxItems(waiting), k => k === 'C1:2.2' ? '#demo' : '#infra')!
    assert.match(text, /^\*Waiting on you \(2\)\*/)
    assert.match(text, /1\. <https:\/\/x\.invalid\/C1:2\.2\|#demo>: Sam asks if the demo can move to Friday\n {3}Draft: Friday works for Ryu/)
    assert.match(text, /2\. <https:\/\/x\.invalid\/C1:1\.1\|#infra>: Which region for the bucket\?/)
    assert.match(text, /`send 1`/)
    assert.match(text, /`skip 2`/)
  })

  test('a draft that copies a past reply of the owner quotes that reply under it (#855)', () => {
    const tsv = row('2026-12-08T10:00:00.000Z', 'open', 'C1:2.2', '', 'Sam asks to move the demo', '', '', '', '', 'Friday works.', 'Friday works if the build is green')
    assert.match(inboxNote(inboxItems(tsv), k => k)!, /Draft: Friday works\.\n {3}Like your reply: "Friday works if the build is green"/)
  })

  test('no open item means no note', () => {
    assert.equal(inboxNote([], () => ''), undefined)
  })
})

describe('the owner works the inbox from the DM', () => {
  test('send N and skip N parse, anything else is a normal task', () => {
    assert.deepEqual(inboxCommand('send 2'), { action: 'send', n: 2 })
    assert.deepEqual(inboxCommand(' Skip 1. '), { action: 'skip', n: 1 })
    for (const text of ['send it', 'send 2 and fix the typo', 'skip', 'send 0']) assert.equal(inboxCommand(text), undefined, text)
  })

  test('a pick resolves against the list the note showed, and only while that item is still open', () => {
    const shown = inboxItems(waiting)
    assert.equal(inboxPick(shown, waiting, { action: 'send', n: 1 }).item?.thread, 'C1:2.2')
    assert.match(inboxPick(shown, waiting, { action: 'send', n: 2 }).refused!, /no draft/)
    assert.match(inboxPick(shown, waiting, { action: 'skip', n: 3 }).refused!, /no item 3/)
    const later = `${waiting}\n${row('2026-12-09T08:00:00.000Z', 'answered', 'C1:2.2', '', '')}`
    assert.match(inboxPick(shown, later, { action: 'send', n: 1 }).refused!, /already answered/)
    assert.equal(inboxPick(shown, waiting, { action: 'skip', n: 2 }).item?.thread, 'C1:1.1')
    const reopened = `${later}\n${open('2026-12-09T09:00:00.000Z', 'C1:2.2', 'A new question', 'A new draft')}`
    assert.match(inboxPick(shown, reopened, { action: 'send', n: 1 }).refused!, /already answered/)
  })
})
