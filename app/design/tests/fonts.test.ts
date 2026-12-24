import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const app = new URL('../../', import.meta.url).pathname
const sheets = ['design', 'design/gallery', 'screens'].flatMap(dir => readdirSync(join(app, dir)).filter(f => f.endsWith('.css')).map(f => join(dir, f)))
const rulesOf = (css: string) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(m => ({ selector: m[1]!.trim(), body: m[2]! })).filter(rule => rule.selector !== 'font-face')
const pixelFamily = /var\(--(dep|pixel)\)/
const codeSelector = /\b(code|pre|kbd)\b|\.code\b/

test('every font rule names Kage\'s two type families, Helvetica Neue for words and Departure Mono for the marks', () => {
  const wrong = sheets.flatMap(sheet => rulesOf(readFileSync(join(app, sheet), 'utf8')).flatMap(rule =>
    [...rule.body.matchAll(/(?:^|;)\s*font(?:-family)?\s*:\s*([^;]+)/g)].map(m => m[1]!.trim())
      .filter(value => !/var\(--(ui|dep|pixel)\)|inherit/.test(value) && !(value.includes('var(--mono)') && codeSelector.test(rule.selector)))
      .map(value => `${sheet} ${rule.selector}: ${value}`)))
  assert.deepEqual(wrong, [])
})

test('Departure Mono is only set on its 11 px grid', () => {
  const wrong = sheets.flatMap(sheet => {
    const rules = rulesOf(readFileSync(join(app, sheet), 'utf8'))
    const pixelClasses = new Set(rules.filter(r => pixelFamily.test(r.body)).flatMap(r => [...r.selector.matchAll(/\.([\w-]+)/g)].map(m => m[1]!).slice(-1)))
    return rules.flatMap(rule => {
      const own = [...rule.selector.matchAll(/\.([\w-]+)/g)].map(m => m[1]!).slice(-1)[0]
      if (rule.body.includes('var(--ui)') || (!pixelFamily.test(rule.body) && !(own && pixelClasses.has(own)))) return []
      const sizes = [...rule.body.matchAll(/(?:^|;)\s*(?:font-size\s*:\s*|font\s*:\s*(?:\d{3}\s+)?)([^\s/;]+)/g)].map(m => m[1]!)
      return sizes.filter(size => !/^\d+px$/.test(size) || Number.parseInt(size, 10) % 11 !== 0).map(size => `${sheet} ${rule.selector}: ${size}`)
    })
  })
  assert.deepEqual(wrong, [])
})

const STANDS_ALONE = [
  'design/TalkBar.module.css .word', 'design/TabBar.module.css .count',
  'design/ListRow.module.css .time', 'design/ListRow.module.css .count', 'design/ListRow.module.css .word',
  'screens/App.module.css .day', 'screens/App.module.css .sideCount', 'design/Tabs.module.css .count',
  'design/AskCard.module.css .age', 'design/Chat.module.css .bars', 'design/RunsStrip.module.css .strip',
  'design/Cast.module.css .cast', 'screens/FirstRun.module.css .mark',
]

test('Departure Mono only sets a wordmark, or a time or count that stands alone, never words inside an Helvetica Neue line', () => {
  const placed = sheets.flatMap(sheet => rulesOf(readFileSync(join(app, sheet), 'utf8'))
    .filter(rule => rule.selector.includes('.') && pixelFamily.test(rule.body))
    .map(rule => `${sheet} .${[...rule.selector.matchAll(/\.([\w-]+)/g)].map(m => m[1]!).slice(-1)[0]}`))
  assert.deepEqual([...new Set(placed)].filter(where => !STANDS_ALONE.includes(where)), [])
})

test('a phone sets words in its own system font, and a computer in Helvetica Neue', () => {
  const css = readFileSync(join(app, 'design/tokens.css'), 'utf8')
  assert.match(css, /--ui: 'Helvetica Neue'/)
  assert.match(css, /@media \(pointer: coarse\) \{ :root \{ --ui: -apple-system, system-ui, Roboto, sans-serif; \} \}/)
})
