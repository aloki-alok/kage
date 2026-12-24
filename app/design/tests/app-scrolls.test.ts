import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const SCROLLS = /\.(scrollTo|scrollBy|scrollIntoView)\(|\.scrollTop\s*[+-]?=(?!=)/
const app = new URL('../../', import.meta.url)
const NO_ANSWERS = ['design/Command.tsx', 'design/TalkBar.tsx', 'screens/Settings.tsx']
const sources = (dir: string) => readdirSync(new URL(dir, app)).filter(f => /\.tsx?$/.test(f) && !f.startsWith('audit')).map(f => dir + f)

test('every place the app scrolls a list that holds answers starts the long wait again', () => {
  const silent = [...sources('design/'), ...sources('screens/'), ...sources('host/')].filter(file => {
    const code = readFileSync(new URL(file, app), 'utf8')
    return SCROLLS.test(code) && !code.includes('startAgain()') && !NO_ANSWERS.includes(file)
  })
  assert.deepEqual(silent, [])
})
