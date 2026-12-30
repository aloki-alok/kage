import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ACCENTS } from '../accent.ts'
import { contrastRatio, readTokens } from '../contrast.ts'

const css = readFileSync(new URL('../tokens.css', import.meta.url), 'utf8'), tokens = readTokens(css)

test('every color has its tokens, and can be read in both themes', () => {
  for (const accent of ACCENTS) {
    assert.match(css, new RegExp(`\\[data-accent=${accent}\\]`))
    for (const theme of ['light', 'dark'] as const) {
      const ratio = (fg: string, bg: string) => contrastRatio(tokens, theme, fg, [bg])
      assert.ok(ratio('on-accent', `${accent}-fill`) >= 3, `${accent} icon on its tile`)
      assert.ok(ratio(`${accent}-ink`, 'bg') >= 4.5, `${accent} words on the page, ${theme}`)
      assert.ok(ratio(`${accent}-ink`, 'well') >= 4.5, `${accent} words on a card, ${theme}`)
      assert.ok(ratio(`${accent}-ink`, 'side') >= 4.5, `${accent} words in the list, ${theme}`)
    }
  }
})
