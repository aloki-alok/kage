import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const SCROLLS = /\.(scrollTo|scrollBy|scrollIntoView)\(|\.scrollTop\s*[+-]?=(?!=)/
const app = new URL('../../', import.meta.url)
const sources = (dir: string) => readdirSync(new URL(dir, app)).filter(f => /\.tsx?$/.test(f) && !f.startsWith('audit')).map(f => dir + f)

test('every place the app scrolls by itself says so, so that move never counts as the person\'s own scroll', () => {
  const silent = [...sources('design/'), ...sources('screens/'), ...sources('host/')].filter(file => {
    const code = readFileSync(new URL(file, app), 'utf8')
    return SCROLLS.test(code) && !code.includes('movedByApp()')
  })
  assert.deepEqual(silent, [])
})
