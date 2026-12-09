import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { mentionEvent, mentionNote, mentionRow, mentionToKeep, unrepliedMentions } from '../mentions.ts'
import type { SlackMessage } from '../slack-message.ts'

const ids = { owner: 'UOWNER001', bot: 'UBOT00001', name: 'kage' }
const msg = (o: Partial<SlackMessage>): SlackMessage => ({ channel: 'C1', ts: '10.1', user: 'UTEAM0001', client_msg_id: 'c1', text: '<@UOWNER001> can you look at the billing bug?', ...o }) as SlackMessage
const H = 3600_000, at = (h: number) => new Date(Date.parse('2026-12-09T00:00:00Z') + h * H).toISOString()
const row = (h: number, cells: string[]) => [at(h), ...cells].join('\t')

describe('Kage notes who mentioned the owner and whether the owner answered (#854)', () => {
  test("a teammate's typed mention of the owner is a mention, in the thread it starts or sits in", () => {
    assert.deepEqual(mentionEvent(msg({}), ids), { kind: 'mention', thread: 'C1:10.1', who: 'UTEAM0001', text: '<@UOWNER001> can you look at the billing bug?' })
    assert.equal(mentionEvent(msg({ thread_ts: '9.9' }), ids)?.thread, 'C1:9.9')
  })

  test("anything the owner posts in a thread is the owner's reply there", () => {
    assert.deepEqual(mentionEvent(msg({ user: 'UOWNER001', thread_ts: '10.1', text: 'on it' }), ids), { kind: 'reply', thread: 'C1:10.1' })
  })

  test('an owner post at the top of the channel answers every open mention in that channel, and only there (#854 review)', () => {
    const top = mentionEvent(msg({ user: 'UOWNER001', ts: '11.1', text: 'answered above' }), ids)!
    const tsv = [row(1, mentionRow({ kind: 'mention', thread: 'C1:10.1', who: 'UTEAM0001', text: 'x' })), row(1, mentionRow({ kind: 'mention', thread: 'C2:10.1', who: 'UTEAM0001', text: 'y' }))].join('\n')
    const kept = mentionToKeep(tsv, top)!
    assert.deepEqual(kept, ['channel-reply', 'C1'])
    assert.deepEqual(unrepliedMentions(`${tsv}\n${row(2, kept)}`, Date.parse(at(10))).map(m => m.thread), ['C2:10.1'])
  })

  test('a mention from a person in another workspace is skipped', () => {
    assert.equal(mentionEvent({ ...msg({}), user_team: 'TOTHER01' }, { ...ids, team: 'THOME001' }), undefined)
    assert.equal(mentionEvent({ ...msg({}), user_team: 'THOME001' }, { ...ids, team: 'THOME001' })?.kind, 'mention')
  })

  test("an owner post is written only where a mention waits, so the ledger does not grow with every message", () => {
    const tsv = row(1, mentionRow({ kind: 'mention', thread: 'C1:1.1', who: 'UTEAM0001', text: 'x' }))
    assert.deepEqual(mentionToKeep(tsv, { kind: 'reply', thread: 'C1:1.1' }), ['reply', 'C1:1.1'])
    assert.equal(mentionToKeep(tsv, { kind: 'reply', thread: 'C9:9.9' }), undefined)
    assert.deepEqual(mentionToKeep('', { kind: 'mention', thread: 'C9:9.9', who: 'U1', text: 'y' }), ['mention', 'C9:9.9', 'U1', 'y'])
  })

  test('a bot post, a message with no owner mention, and a task for Kage are not mentions', () => {
    assert.equal(mentionEvent(msg({ client_msg_id: undefined, bot_id: 'B1' }), ids), undefined)
    assert.equal(mentionEvent(msg({ text: 'can someone look at billing?' }), ids), undefined)
    assert.equal(mentionEvent(msg({ text: '<@UBOT00001> ask <@UOWNER001> about billing' }), ids), undefined)
  })
})

describe('the daily note lists mentions the owner left unanswered for 2 hours (#854)', () => {
  const now = Date.parse(at(10))
  const tsv = [
    row(1, mentionRow({ kind: 'mention', thread: 'C1:1.1', who: 'UTEAM0001', text: 'billing bug?' })),
    row(2, mentionRow({ kind: 'mention', thread: 'C2:2.2', who: 'UTEAM0002', text: 'deploy window?' })),
    row(3, mentionRow({ kind: 'reply', thread: 'C2:2.2' })),
    row(9, mentionRow({ kind: 'mention', thread: 'C3:3.3', who: 'UTEAM0003', text: 'fresh one' })),
  ].join('\n')

  test('only a mention over 2 hours old, with no reply since, is listed', () => {
    assert.deepEqual(unrepliedMentions(tsv, now).map(m => m.thread), ['C1:1.1'])
  })

  test('a mention after the owner replied opens the thread again, and one already shown is not listed again', () => {
    const again = `${tsv}\n${row(4, mentionRow({ kind: 'mention', thread: 'C2:2.2', who: 'UTEAM0002', text: 'and now?' }))}`
    assert.deepEqual(unrepliedMentions(again, now).map(m => m.thread), ['C1:1.1', 'C2:2.2'])
    assert.deepEqual(unrepliedMentions(`${again}\n${row(5, ['shown', 'C1:1.1'])}`, now).map(m => m.thread), ['C2:2.2'])
  })

  test('a mention older than 3 days is left out, but a newer one in the same thread still counts', () => {
    assert.deepEqual(unrepliedMentions(tsv, now + 4 * 24 * H), [])
    const later = `${tsv}\n${row(90, mentionRow({ kind: 'mention', thread: 'C1:1.1', who: 'UTEAM0001', text: 'ping again' }))}`
    assert.deepEqual(unrepliedMentions(later, now + 4 * 24 * H).map(m => m.text), ['ping again'])
  })

  test('the note names who, where, and what they said, with no broadcast tag', () => {
    const note = mentionNote([{ thread: 'C1:1.1', who: 'UTEAM0001', text: '<!channel> billing bug?', when: at(1) }], k => (k === 'C1:1.1' ? '#billing' : k))!
    assert.match(note, /^\*Mentioned, no reply from you \(1\)\*\n• <@UTEAM0001> in #billing: billing bug\?$/)
    assert.equal(mentionNote([], k => k), undefined)
  })
})
