import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markdownBlocks, markdownSpans } from '../markdown.ts'

test('paragraphs, headings, bullet and numbered lists, and code fences each become their own block', () => {
  const blocks = markdownBlocks('**Where it stopped:**\n- Slice 1 is built\n- The review found one crash\n\n1. Run it\n2. Read the log\n\n```\ncd ~/kage-mac-app\n```\n## Next\nThe commit says it.\nSecond line.')
  assert.deepEqual(blocks.map(b => b.kind), ['p', 'list', 'list', 'code', 'h', 'p'])
  assert.deepEqual(blocks[1], { kind: 'list', ordered: false, items: [[{ kind: 'text', text: 'Slice 1 is built' }], [{ kind: 'text', text: 'The review found one crash' }]] })
  assert.equal(blocks[2]!.kind === 'list' && blocks[2]!.ordered, true)
  assert.deepEqual(blocks[3], { kind: 'code', text: 'cd ~/kage-mac-app' })
  assert.deepEqual(blocks[5], { kind: 'p', spans: [{ kind: 'text', text: 'The commit says it.\nSecond line.' }] })
})

test('inline marks from Markdown and Slack both read: bold, italic, code and links', () => {
  assert.deepEqual(markdownSpans('a **b** *c* _d_ `e` [f](https://x.dev/f) <https://y.dev|g> <https://z.dev>'), [
    { kind: 'text', text: 'a ' }, { kind: 'bold', text: 'b' }, { kind: 'text', text: ' ' }, { kind: 'bold', text: 'c' }, { kind: 'text', text: ' ' },
    { kind: 'italic', text: 'd' }, { kind: 'text', text: ' ' }, { kind: 'code', text: 'e' }, { kind: 'text', text: ' ' },
    { kind: 'link', text: 'f', href: 'https://x.dev/f' }, { kind: 'text', text: ' ' }, { kind: 'link', text: 'g', href: 'https://y.dev' }, { kind: 'text', text: ' ' },
    { kind: 'link', text: 'https://z.dev', href: 'https://z.dev' },
  ])
})

test('a link that is not http or https stays text, so a reply cannot plant a script link', () => {
  assert.deepEqual(markdownSpans('[x](javascript:alert(1))'), [{ kind: 'text', text: '[x](javascript:alert(1))' }])
})

test('a code fence that never closes keeps the rest as code instead of losing it', () => {
  assert.deepEqual(markdownBlocks('look:\n```\nline one\nline two'), [{ kind: 'p', spans: [{ kind: 'text', text: 'look:' }] }, { kind: 'code', text: 'line one\nline two' }])
})
