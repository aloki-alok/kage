import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { briefOf, briefRefusal, withBrief } from '../ask-brief.ts'
import { openWaiting, tsvRow, waitingRows } from '../ledgers.ts'

const BRIEF = {
  about: 'Readers can keep a library book on hold until they pick it up.',
  now: 'When a hold ran out, the page failed for a while. The fix is tested and merged.',
  pick: 'Deploy it now. Until then the page keeps failing now and then.',
}
const at = '2026-12-30T01:00:00.000Z'

describe('the brief on a question for the owner', () => {
  test('is taken when all three lines are there', () => {
    assert.equal(briefRefusal(BRIEF), undefined)
  })

  test('is refused when a line is missing, empty or too long, and the refusal names the line', () => {
    assert.match(briefRefusal(undefined) ?? '', /about, now and pick/)
    for (const line of ['about', 'now', 'pick'] as const) {
      assert.match(briefRefusal({ ...BRIEF, [line]: ' ' }) ?? '', new RegExp(`\\b${line}\\b`))
      assert.match(briefRefusal({ ...BRIEF, [line]: 'a'.repeat(241) }) ?? '', new RegExp(`\\b${line}\\b.*240`))
    }
  })

  test('is refused when about leans on a code the owner would have to look up', () => {
    for (const code of ['shop-api #12 fixes it', 'Job ab12cd34 checks numbers', 'The probe /home/ada/scripts/watch.py', 'Run `kage schedule resume`']) {
      assert.match(briefRefusal({ ...BRIEF, about: code }) ?? '', /about.*(number|code)/)
    }
    assert.equal(briefRefusal({ ...BRIEF, about: 'We are #1 for this: the book fair sells tickets for $4 until 7 May, 24/7.' }), undefined)
    assert.equal(briefRefusal({ ...BRIEF, now: 'Pull request #12 is merged.' }), undefined)
  })

  test('survives the waiting list with every other cell in place', () => {
    const cells = withBrief(['open', 'C1:5.5', 'https://x.example', 'Deploy it?', '', '', '', '', '', '', '["Yes","No"]'], BRIEF)
    const [row] = openWaiting(tsvRow([at, ...cells]))
    assert.deepEqual(row, { when: at, thread: 'C1:5.5', link: 'https://x.example', what: 'Deploy it?', options: ['Yes', 'No'], brief: BRIEF })
    assert.deepEqual(waitingRows(tsvRow([at, ...cells]), () => '#ops')[0]!.brief, BRIEF)
  })

  test('is left out of a question saved before briefs, or saved broken', () => {
    assert.equal('brief' in openWaiting(tsvRow([at, 'open', 'C1:5.5', '', 'Deploy it?']))[0]!, false)
    for (const cell of [undefined, '', '{', '[]', '{"about":"x"}']) assert.equal(briefOf(cell), undefined)
    assert.deepEqual(withBrief(['open', 'C1:5.5'], undefined), ['open', 'C1:5.5'])
  })
})
