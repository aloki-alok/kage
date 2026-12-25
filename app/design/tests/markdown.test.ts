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
  assert.equal(blocks[1]!.kind === 'list' && blocks[1]!.items.length, 2)
  assert.equal(blocks[1]!.kind === 'list' && blocks[1]!.inner?.[0]?.[0]?.kind, 'list')
})

test('Slack escapes &lt; &gt; and &amp; in text and code, and the chat shows the real characters', () => {
  assert.deepEqual(markdownSpans('a &lt;b&gt; &amp;amp; `x &gt; 1`'), [
    { kind: 'text', text: 'a <b> &amp; ' }, { kind: 'code', text: 'x > 1' },
  ])
  assert.deepEqual(markdownBlocks('```\nif a &lt; b &amp;&amp; c\n```'), [{ kind: 'code', text: 'if a < b && c' }])
})

test('an escaped angle bracket never turns into a link or a mention', () => {
  assert.deepEqual(markdownSpans('&lt;https://x.dev|y&gt; &lt;@U1&gt;'), [
    { kind: 'text', text: '<' }, { kind: 'link', text: 'https://x.dev', href: 'https://x.dev' }, { kind: 'text', text: '|y> <@U1>' },
  ])
})

test('lines that start with > or Slack\'s &gt; form one quote, and lists and code inside it still read', () => {
  const blocks = markdownBlocks('Sent to them:\n&gt; Open items:\n&gt; • one: 10 runs\n&gt; • two: 1 run\n&gt;\n&gt; ```{"a":1}```\n> Questions:\n> 1. When?\nSource: the log.')
  assert.deepEqual(blocks, [
    { kind: 'p', spans: [{ kind: 'text', text: 'Sent to them:' }] },
    { kind: 'quote', blocks: [
      { kind: 'p', spans: [{ kind: 'text', text: 'Open items:' }] },
      { kind: 'list', ordered: false, start: 1, items: [[{ kind: 'text', text: 'one: 10 runs' }], [{ kind: 'text', text: 'two: 1 run' }]] },
      { kind: 'code', text: '{"a":1}' },
      { kind: 'p', spans: [{ kind: 'text', text: 'Questions:' }] },
      { kind: 'list', ordered: true, start: 1, items: [[{ kind: 'text', text: 'When?' }]] },
    ] },
    { kind: 'p', spans: [{ kind: 'text', text: 'Source: the log.' }] },
  ])
})

test('Slack strikethrough ~text~ reads as struck text', () => {
  assert.deepEqual(markdownSpans('was ~old~ now'), [{ kind: 'text', text: 'was ' }, { kind: 'strike', text: 'old' }, { kind: 'text', text: ' now' }])
})

test('a bare URL stops before an escaped > and keeps an escaped & in its query', () => {
  assert.deepEqual(markdownSpans('(https://z.dev&gt;) https://x.dev/?a=1&amp;b=2'), [
    { kind: 'text', text: '(' }, { kind: 'link', text: 'https://z.dev', href: 'https://z.dev' }, { kind: 'text', text: '>) ' },
    { kind: 'link', text: 'https://x.dev/?a=1&b=2', href: 'https://x.dev/?a=1&b=2' },
  ])
})

test('a Slack link with a label shows the label, a mail link shows the address, and a broadcast reads as @here', () => {
  assert.deepEqual(markdownSpans('<DM with Kage|Remove pricing exp 3> (since 12-06)'), [{ kind: 'text', text: 'Remove pricing exp 3' }, { kind: 'text', text: ' (since 12-06)' }])
  assert.deepEqual(markdownSpans('mail <mailto:a@b.io|a@b.io> now'), [{ kind: 'text', text: 'mail ' }, { kind: 'text', text: 'a@b.io' }, { kind: 'text', text: ' now' }])
  assert.deepEqual(markdownSpans('<!here> ship it'), [{ kind: 'text', text: '@here' }, { kind: 'text', text: ' ship it' }])
})

test('an image from Kage\'s own files or a data URL becomes a picture, and a web image stays a link', () => {
  assert.deepEqual(markdownSpans('![The dialer chart](/api/file?ref=shots%2Fchart.png)'), [{ kind: 'image', alt: 'The dialer chart', src: '/api/file?ref=shots%2Fchart.png' }])
  assert.deepEqual(markdownSpans('![dot](data:image/png;base64,iVBOR)'), [{ kind: 'image', alt: 'dot', src: 'data:image/png;base64,iVBOR' }])
  assert.deepEqual(markdownSpans('See ![a chart](https://example.org/chart.png) here'), [{ kind: 'text', text: 'See ' }, { kind: 'link', text: 'a chart', href: 'https://example.org/chart.png' }, { kind: 'text', text: ' here' }])
  assert.deepEqual(markdownSpans('![x](javascript:alert(1))'), [{ kind: 'text', text: '![x](javascript:alert(1))' }])
})

test('message text shows emoji, and code and link addresses stay as written', () => {
  assert.deepEqual(markdownSpans(':tada: *:bug: fixed* `:bug:` [:fire: log](https://x.dev/:bug:) https://y.dev/:bug:x'), [
    { kind: 'text', text: '🎉 ' }, { kind: 'bold', text: '🐛 fixed' }, { kind: 'text', text: ' ' }, { kind: 'code', text: ':bug:' }, { kind: 'text', text: ' ' },
    { kind: 'link', text: '🔥 log', href: 'https://x.dev/:bug:' }, { kind: 'text', text: ' ' }, { kind: 'link', text: 'https://y.dev/:bug:x', href: 'https://y.dev/:bug:x' },
  ])
  assert.deepEqual(markdownBlocks('```\n:bug:\n```'), [{ kind: 'code', text: ':bug:' }])
})

test('a bullet under a numbered step stays inside that step, and the numbers go on', () => {
  const [list, ...rest] = markdownBlocks('1. Raise the count\n2. Add a jitter\n   - Only above 200 calls\n3. Restart')
  assert.equal(rest.length, 0)
  assert.ok(list?.kind === 'list')
  assert.equal(list.items.length, 3)
  assert.deepEqual(list.inner?.[1], [{ kind: 'list', ordered: false, start: 1, items: [[{ kind: 'text', text: 'Only above 200 calls' }]] }])
})

test('a bullet nests under the bullet above it, even when the list starts indented', () => {
  const [list] = markdownBlocks('  - a\n- b\n  - c')
  assert.ok(list?.kind === 'list')
  assert.equal(list.items.length, 2)
  assert.equal(list.inner?.[1]?.length, 1)
})

test('a link keeps the brackets that belong to it and leaves out the one around it', () => {
  const planet = 'https://x.dev/Mercury_(planet)'
  const hrefs = (text: string) => markdownSpans(text).flatMap(s => (s.kind === 'link' ? [s.href] : []))
  assert.deepEqual(hrefs(`See ${planet}, then rest`), [planet])
  assert.deepEqual(hrefs(`(see ${planet}).`), [planet])
  assert.deepEqual(hrefs(`[doc](${planet}) and [b](https://x.dev/b)`), [planet, 'https://x.dev/b'])
  assert.deepEqual(hrefs('(https://x.dev/a) and https://x.dev/a(b and (https://x.dev/c).'), ['https://x.dev/a', 'https://x.dev/a(b', 'https://x.dev/c'])
  for (const whole of ['https://x.dev/d?g=(time:(from:now-15m,to:now))&a=1', 'https://x.dev/a(b(c))-d', 'https://x.dev/a)?b=1', 'https://x.dev/a)b']) assert.deepEqual(hrefs(`see ${whole}, ok`), [whole])
  for (const mark of ['?', '!', '"', ']', '*']) assert.deepEqual(hrefs(`is it (https://x.dev/a)${mark} ok`), ['https://x.dev/a'], mark)
  assert.deepEqual(hrefs('https://x.dev/f(a(b)) and [x](https://x.dev/f(a(b))) ok'), ['https://x.dev/f(a(b))', 'https://x.dev/f(a(b))'])
  const from = Date.now()
  markdownSpans(`https://x.dev/${')'.repeat(20_000)}a`), markdownSpans(`https://x.dev/${'((a)'.repeat(5000)}`)
  markdownSpans(`https://x.dev/${'(.)'.repeat(4000)}`), markdownSpans(`[a](https://x.dev/${'(a)'.repeat(4000)}`)
  assert.ok(Date.now() - from < 500, `${Date.now() - from} ms`)
})
