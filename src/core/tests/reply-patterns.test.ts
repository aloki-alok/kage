import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReplies, repliesNote, replyRow, savedReply, type ReplyPattern } from '../reply-patterns.ts'

const owner = { 'C1:5.5': 'Friday works if the build is green, otherwise Monday.', 'C2:6.6': 'Send them the staging link, not prod.' }
const r = (o: Partial<ReplyPattern> = {}): ReplyPattern => ({ key: 'C1:5.5', asked: 'A teammate asks to move a demo', quote: 'Friday works if the build is green', ...o })
const tsv = (...rows: ReplyPattern[]) => rows.map(x => ['2026-12-08T03:00:00.000Z', ...replyRow(x)].join('\t')).join('\n')

describe('the dream keeps how the owner answered, only from their own words (#855)', () => {
  test('a reply quoted from the owner is kept', () => {
    assert.deepEqual(checkReplies([r()], owner, '').kept, [r()])
  })

  test("a quote that is not the owner's words is dropped", () => {
    assert.match(checkReplies([r({ quote: 'Ship it to prod tonight' })], owner, '').dropped[0]!.why, /not the owner's words/)
  })

  test('a reply with no question it answers is dropped', () => {
    assert.match(checkReplies([r({ asked: '  ' })], owner, '').dropped[0]!.why, /question/)
  })

  test('a reply already saved is not saved twice, and at most 10 a night', () => {
    assert.match(checkReplies([r()], owner, tsv(r())).dropped[0]!.why, /already/)
    const many = Array.from({ length: 12 }, (_, i) => ({ key: `C${i}:1.1`, text: `answer number ${i} for the team` }))
    const kept = checkReplies(many.map(m => r({ key: m.key, quote: m.text })), Object.fromEntries(many.map(m => [m.key, m.text])), '').kept
    assert.equal(kept.length, 10)
  })
})

describe('a draft names the saved reply it copies (#855)', () => {
  const saved = tsv(r(), r({ key: 'C2:6.6', asked: 'A teammate asks for a demo link', quote: 'Send them the staging link, not prod.' }))

  test('a part of a saved reply finds that whole reply', () => {
    assert.equal(savedReply(saved, 'friday works if the build'), 'Friday works if the build is green')
  })

  test('words the owner never saved, or a scrap too short to tell, find nothing', () => {
    assert.equal(savedReply(saved, 'Friday works for me'), undefined)
    assert.equal(savedReply(saved, 'staging'), undefined)
    assert.equal(savedReply('', 'Friday works if the build is green'), undefined)
  })

  test("the memory note holds only the owner's checked words, newest first, never the dream's own label", () => {
    const note = repliesNote(saved)
    assert.ok(note.indexOf('staging link') < note.indexOf('Friday works'))
    assert.match(note, /^- "Friday works if the build is green"$/m)
    assert.doesNotMatch(note, /A teammate asks/)
  })
})
