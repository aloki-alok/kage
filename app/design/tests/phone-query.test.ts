import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { PHONE_QUERY } from '../phone-query.ts'

type Screen = { width: number; height: number; pointer: 'fine' | 'coarse' }

const matches = (query: string, screen: Screen) => query.split(',').some(branch => branch.split(' and ').every(part => {
  const [, name, value] = /\(([a-z-]+): (\w+?)(?:px)?\)/.exec(part) ?? []
  if (name === 'max-width') return screen.width <= Number(value)
  if (name === 'max-height') return screen.height <= Number(value)
  if (name === 'pointer') return screen.pointer === value
  throw new Error(`cannot read ${part}`)
}))

test('a computer window of any size is not a phone', () => {
  for (const [width, height] of [[360, 800], [680, 900], [719, 400], [1400, 450]]) assert.equal(matches(PHONE_QUERY, { width: width!, height: height!, pointer: 'fine' }), false, `${width}x${height}`)
})

test('a narrow or short touch screen is a phone, and a tablet is not', () => {
  for (const [width, height] of [[360, 780], [390, 844], [844, 390]]) assert.equal(matches(PHONE_QUERY, { width: width!, height: height!, pointer: 'coarse' }), true)
  assert.equal(matches(PHONE_QUERY, { width: 1024, height: 768, pointer: 'coarse' }), false)
})

test('every style rule for the phone layout asks the same question as the app', () => {
  const dir = new URL('..', import.meta.url)
  const stray = readdirSync(dir).filter(f => f.endsWith('.css')).flatMap(f => [...readFileSync(new URL(f, dir), 'utf8').matchAll(/@media ([^{]*max-height: 500px[^{]*?max-width[^{]*|[^{]*max-width[^{]*max-height: 500px[^{]*?) \{/g)].filter(m => m[1]!.replaceAll('(prefers-reduced-transparency: reduce) and ', '') !== PHONE_QUERY).map(m => `${f}: ${m[1]}`))
  assert.deepEqual(stray, [])
})
