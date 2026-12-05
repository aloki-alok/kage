import { test } from 'node:test'
import assert from 'node:assert/strict'
import { markdownBlocks, markdownSpans } from '../markdown.ts'

test('paragraphs, headings, bullet and numbered lists, and code fences each become their own block', () => {
  const blocks = markdownBlocks('**Where it stopped:**\n- Slice 1 is built\n- The review found one crash\n\n1. Run it\n2. Read the log\n\n```\ncd ~/kage-mac-app\n```\n## Next\nThe commit says it.\nSecond line.')
  assert.deepEqual(blocks.map(b => b.kind), ['p', 'list', 'list', 'code', 'h', 'p'])
  assert.deepEqual(blocks[1], { kind: 'list', ordered: false, start: 1, items: [[{ kind: 'text', text: 'Slice 1 is built' }], [{ kind: 'text', text: 'The review found one crash' }]] })
  assert.equal(blocks[2]!.kind === 'list' && blocks[2]!.ordered, true)
  assert.equal(blocks[2]!.kind === 'list' && blocks[2]!.start, 1)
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

test('a fence on the same line as its code, as Slack writes it, is code and the lines after it stay text', () => {
  assert.deepEqual(markdownBlocks('Try this:\n```kage restart --cut-running```\nIf it fails, read the log.'), [
    { kind: 'p', spans: [{ kind: 'text', text: 'Try this:' }] }, { kind: 'code', text: 'kage restart --cut-running' }, { kind: 'p', spans: [{ kind: 'text', text: 'If it fails, read the log.' }] },
  ])
  assert.deepEqual(markdownBlocks('```\ncd ~/x```\nAfter.'), [{ kind: 'code', text: 'cd ~/x' }, { kind: 'p', spans: [{ kind: 'text', text: 'After.' }] }])
  assert.deepEqual(markdownBlocks('```ts\nconst a = 1\n```'), [{ kind: 'code', text: 'const a = 1' }])
})

test('a numbered list keeps the number it starts at', () => {
  const [, list] = markdownBlocks('Steps:\n3. Run it\n4. Read the log')
  assert.deepEqual(list, { kind: 'list', ordered: true, start: 3, items: [[{ kind: 'text', text: 'Run it' }], [{ kind: 'text', text: 'Read the log' }]] })
})

test('a Slack link to a script scheme stays text', () => {
  assert.deepEqual(markdownSpans('<javascript:alert(1)|x>'), [{ kind: 'text', text: '<javascript:alert(1)|x>' }])
})

test('a GitHub pipe table becomes a table block with trimmed, parsed and padded cells', () => {
  const blocks = markdownBlocks('| Name | Qty |\n|---|:--:|\n| **Apples** | 3 |\n| Pears |')
  assert.deepEqual(blocks, [{
    kind: 'table',
    head: [[{ kind: 'text', text: 'Name' }], [{ kind: 'text', text: 'Qty' }]],
    rows: [
      [[{ kind: 'bold', text: 'Apples' }], [{ kind: 'text', text: '3' }]],
      [[{ kind: 'text', text: 'Pears' }], []],
    ],
  }])
})

test('a pipe line with no separator row on the next line stays a paragraph', () => {
  assert.deepEqual(markdownBlocks('| not a table\n| second line'), [
    { kind: 'p', spans: [{ kind: 'text', text: '| not a table\n| second line' }] },
  ])
})

test('a table ends at the first line that does not start with a pipe', () => {
  assert.deepEqual(markdownBlocks('| a | b |\n| --- | --- |\n| 1 | 2 |\nAfter.').map(b => b.kind), ['table', 'p'])
})

test('a bare http or https URL in text becomes a link', () => {
  assert.deepEqual(markdownSpans('see https://x.dev/f and http://y.dev now'), [
    { kind: 'text', text: 'see ' },
    { kind: 'link', text: 'https://x.dev/f', href: 'https://x.dev/f' },
    { kind: 'text', text: ' and ' },
    { kind: 'link', text: 'http://y.dev', href: 'http://y.dev' },
    { kind: 'text', text: ' now' },
  ])
})

test('trailing punctuation after a bare URL stays text', () => {
  assert.deepEqual(markdownSpans('see https://x.dev/f).'), [
    { kind: 'text', text: 'see ' },
    { kind: 'link', text: 'https://x.dev/f', href: 'https://x.dev/f' },
    { kind: 'text', text: ').' },
  ])
  assert.deepEqual(markdownSpans('read https://x.dev/f, then'), [
    { kind: 'text', text: 'read ' },
    { kind: 'link', text: 'https://x.dev/f', href: 'https://x.dev/f' },
    { kind: 'text', text: ', then' },
  ])
})

test('a URL already inside a markdown or Slack link is not linked twice', () => {
  assert.deepEqual(markdownSpans('[x](https://x.dev/f)'), [{ kind: 'link', text: 'x', href: 'https://x.dev/f' }])
  assert.deepEqual(markdownSpans('<https://x.dev|label>'), [{ kind: 'link', text: 'label', href: 'https://x.dev' }])
})

test('a Slack mention becomes a mention span and a channel ref becomes text', () => {
  assert.deepEqual(markdownSpans('ping <@U0123ABC> in <#C0123|general>'), [
    { kind: 'text', text: 'ping ' },
    { kind: 'mention', id: 'U0123ABC' },
    { kind: 'text', text: ' in ' },
    { kind: 'text', text: '#general' },
  ])
})

test("Slack's bullets, nested ones included, read as list items", () => {
  const blocks = markdownBlocks('Status:\n• Builds are up\n  ◦ Acme is back\n• Mail is fine')
  assert.deepEqual(blocks.map(b => b.kind), ['p', 'list'])
  assert.equal(blocks[1]!.kind === 'list' && blocks[1]!.items.length, 3)
})
