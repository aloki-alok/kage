import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { hubClocks, lapsedYes } from '../clocks.ts'

const VALUE = 'one value to keep hidden'
const hide = (s: string) => s.replaceAll(VALUE, '[secret]')

test('the notice about an expired yes hides a private value before it is cut, and in the place', () => {
  const told: string[] = []
  const call = { key: 'dm', tool: 'Bash', input: { command: `echo ${'far '.repeat(70)}${VALUE}` }, task: {} }
  lapsedYes({ deferred: { lapsed: () => [call] }, owner: { say: (t: string) => void told.push(t) }, whereOf: () => `#${VALUE}`, hide } as never).run(0)
  assert.equal(told.length, 1)
  assert.doesNotMatch(told[0]!, /one va/)
  assert.match(told[0]!, /in #\[secret\], .*\[secret\]/s)
})

test('the doctor and the daily note wait for a settled computer', () => {
  const any: unknown = new Proxy(() => any, { get: (_, k) => k === Symbol.iterator ? function* () {} : k === Symbol.toPrimitive ? () => '' : any, apply: () => any })
  const dir = mkdtempSync(`${tmpdir()}/kage-clocks-`)
  writeFileSync(`${dir}/package.json`, '{"version":"0.0.0"}')
  const own: Record<string, unknown> = { DIR: dir, CODE: dir, OWNER_KEY: dir, config: { telemetry: false } }
  const parts = new Proxy({}, { get: (_, k) => own[String(k)] ?? any })
  assert.deepEqual(hubClocks(parts as never).filter(j => j.settled === true).map(j => j.name), ['doctor', 'daily note'])
})
