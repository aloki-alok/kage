import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clip, emojify } from '../emoji.ts'

const same = (table: [string, string][]) => assert.deepEqual(table.map(([raw]) => emojify(raw)), table.map(([, shown]) => shown))

test('a Slack emoji name becomes the emoji, with aliases and skin tones', () => {
  same([
    [':beetle: Bug from support', '🪲 Bug from support'],
    [':+1: :thumbsup: :-1:', '👍 👍 👎'],
    [':bug::fire:', '🐛🔥'],
    [':wave::skin-tone-3:', '👋🏼'],
    [':point_up::skin-tone-2:', '☝🏻'],
    [':man-raising-hand::skin-tone-6:', '🙋🏿‍♂️'],
    [':smile::skin-tone-3:', '😄🏼'],
    ['Done:tada: and (:white_check_mark:)', 'Done🎉 and (✅)'],
    ['all good :100:.', 'all good 💯.'],
  ])
})

test('text that only looks like an emoji name stays as written', () => {
  const kept = [
    ':our-logo: shipped', 'at 10:30:45 today', '9:00-10:00', 'std::vector::iterator', 'std::ring::buffer', 'Config::x: true', 'host:x:port', '10:100:200',
    'see https://x.dev/a:bug:b now', 'mailto:a:bug:@x.dev', '[log](/api/file?ref=:bug:)', 'run `echo :bug:` first', '```\n:bug:\n```', '```\n:bug:', 'cut `git log :bug:', ':bug', 'bug: fixed :', ':Bug:',
  ]
  assert.deepEqual(kept.map(emojify), kept)
  assert.equal(emojify('`:bug:` is :bug:'), '`:bug:` is 🐛')
})

test('a cut never leaves half of an emoji', () => {
  assert.equal(clip('ab🐛', 3), 'ab')
  assert.equal(clip('ab🐛', 4), 'ab🐛')
})
