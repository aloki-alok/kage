import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { contrastRatio, readTokens, resolveColor, type Theme } from '../contrast.ts'

const tokens = readTokens(readFileSync(new URL('../tokens.css', import.meta.url), 'utf8'))
const THEMES: Theme[] = ['light', 'dark']
const TEXT = 4.5
const MARK = 3

const PAIRS: { fg: string, layers: string[], min: number, use: string }[] = [
  { fg: 'text', layers: ['bg'], min: TEXT, use: 'chat text' },
  { fg: 'text-2', layers: ['bg'], min: TEXT, use: 'secondary text, step lines' },
  { fg: 'text-3', layers: ['bg'], min: TEXT, use: 'times, placeholders, headers, sidebar meta' },
  { fg: 'text-3', layers: ['well'], min: TEXT, use: 'work panel meta' },
  { fg: 'text', layers: ['fill', 'bg'], min: TEXT, use: 'selected sidebar row' },
  { fg: 'text-2', layers: ['well'], min: TEXT, use: 'panel step lines' },
  { fg: 'bg', layers: ['text'], min: TEXT, use: 'primary button label' },
  { fg: 'bg', layers: ['primary-hover'], min: TEXT, use: 'primary button on hover' },
  { fg: 'orange-text', layers: ['bg'], min: TEXT, use: 'Needs you label, and the needs-you and failed sign in the sidebar' },
  { fg: 'orange', layers: ['bg'], min: MARK, use: 'Needs you pixel mark' },
  { fg: 'on-orange', layers: ['orange-badge'], min: TEXT, use: 'decision count badge on the Kage tile' },
  { fg: 'orange-text', layers: ['fill', 'bg'], min: TEXT, use: 'needs-you and failed sign on the selected sidebar row' },
  { fg: 'text-2', layers: ['fill', 'bg'], min: TEXT, use: 'open step line and banner text' },
  { fg: 'text-3', layers: ['fill', 'bg'], min: TEXT, use: 'step time on the open step line, and the sidebar search field' },
  { fg: 'text-3', layers: ['side'], min: TEXT, use: 'tertiary text on the sidebar surface' },
  { fg: 'ring', layers: ['bg'], min: MARK, use: 'focus ring' },
  { fg: 'orange-text', layers: ['orange-soft', 'bg'], min: TEXT, use: 'status line text on its soft wash' },
  { fg: 'on-danger', layers: ['danger'], min: TEXT, use: 'destructive button label' },
  { fg: 'danger-text', layers: ['bg'], min: TEXT, use: 'failed state text next to what failed' },
  { fg: 'text', layers: ['well'], min: TEXT, use: 'secondary button label and the owner bubble' },
  { fg: 'text-2', layers: ['side'], min: TEXT, use: 'second line of a list row' },
  { fg: 'text', layers: ['bubble'], min: TEXT, use: 'the owner’s own words' },
  { fg: 'text-3', layers: ['bubble'], min: TEXT, use: 'sending and waiting beside the owner’s own words' },
  { fg: 'text', layers: ['answer'], min: TEXT, use: 'an answer button' },
  { fg: 'text-3', layers: ['answer'], min: TEXT, use: 'the hint to write your own answer' },
]

for (const theme of THEMES) {
  for (const pair of PAIRS) {
    test(`${theme}: ${pair.fg} on ${pair.layers.join(' over ')} (${pair.use}) reaches ${pair.min}:1`, () => {
      const ratio = contrastRatio(tokens, theme, pair.fg, pair.layers)
      assert.ok(ratio >= pair.min, `${ratio.toFixed(2)}:1 is under ${pair.min}:1`)
    })
  }
}

test('black on white is 21:1 and #777 on white is just under 4.5:1', () => {
  const page = readTokens(':root { --black: #000000; --white: #ffffff; --grey: #777777; }')
  assert.equal(contrastRatio(page, 'light', 'black', ['white']).toFixed(1), '21.0')
  assert.equal(contrastRatio(page, 'light', 'grey', ['white']).toFixed(2), '4.48')
})

test('an oklab half mix of black and white lands on #636363', () => {
  const page = readTokens(':root { --mid: color-mix(in oklab, #000000 50%, #ffffff); }')
  const mid = resolveColor(page, 'light', 'mid')
  assert.deepEqual(mid.rgb.map(channel => Math.round(channel * 255)), [99, 99, 99])
})

test('light-dark picks the side for the theme, and a mix with transparent keeps the colour at that alpha', () => {
  const page = readTokens(':root { --ink: light-dark(#000000, #ffffff); --wash: color-mix(in oklab, var(--ink) 10%, transparent); }')
  assert.deepEqual(resolveColor(page, 'dark', 'ink').rgb, [1, 1, 1])
  const wash = resolveColor(page, 'light', 'wash')
  assert.deepEqual(wash.rgb.map(channel => Math.round(channel * 255)), [0, 0, 0])
  assert.equal(wash.alpha.toFixed(2), '0.10')
})
