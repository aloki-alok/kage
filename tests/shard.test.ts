import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { pick, SLOW_FIRST } from './shard.ts'

const ROOT = new URL('..', import.meta.url).pathname
const WORKFLOW = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const job = (name: string) => new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)+)`, 'm').exec(WORKFLOW)?.[1] ?? ''
const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', SLOW_FIRST[1]!, SLOW_FIRST[0]!]

test('the shards together run every file exactly once', () => {
  for (const n of [1, 2, 3, 4, 7]) {
    const run = Array.from({ length: n }, (_, i) => pick(files, `${i + 1}/${n}`)).flat()
    assert.deepEqual(run.toSorted(), files.toSorted(), `${n} shards`)
  }
  assert.deepEqual(pick(files, undefined).toSorted(), files.toSorted())
})

test('slow files start first, and different shards take them', () => {
  assert.deepEqual(pick(files, undefined).slice(0, 3), [SLOW_FIRST[0], SLOW_FIRST[1], 'a'])
  assert.equal(pick(files, '1/2')[0], SLOW_FIRST[0])
  assert.equal(pick(files, '2/2')[0], SLOW_FIRST[1])
})

test('every file named slow exists and is named once', () => {
  assert.ok(SLOW_FIRST.length > 0)
  assert.deepEqual(SLOW_FIRST.filter(f => !existsSync(`${ROOT}${f}`)), [])
  assert.equal(new Set(SLOW_FIRST).size, SLOW_FIRST.length)
})

test('a shard that does not exist stops the run instead of passing with nothing', () => {
  for (const bad of ['0/4', '5/4', '1/0', '1', 'a/b', '1/4/2', '']) assert.throws(() => pick(files, bad), /shard/, bad)
  const ran = spawnSync(process.execPath, [`${ROOT}tests/run.ts`, '--shard=5/4', 'tests/shard.test.ts'], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 })
  assert.equal(ran.status, 1, ran.stdout + ran.stderr)
  assert.match(ran.stderr, /shard/)
})

test('ci runs one shard for each entry of its matrix', () => {
  const shards = /shard: \[([\d, ]+)\]/.exec(job('shard'))?.[1]?.split(', ').map(Number) ?? []
  assert.ok(shards.length > 1)
  assert.deepEqual(shards, shards.map((_, i) => i + 1))
  assert.match(job('shard'), /- run: npm test -- --shard=\$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}\n/)
  assert.match(job('shard'), /fail-fast: false/)
  assert.match(job('shard'), /- run: npm run typecheck\n        if: matrix\.shard == 1\n/)
  assert.match(job('shard'), /- run: npm run eval\n        if: matrix\.shard == 1\n/)
  assert.doesNotMatch(job('shard'), /--shard=.*\n        if:/, 'every shard runs its tests')
  assert.doesNotMatch(job('shard'), /continue-on-error/, 'a failed step fails its shard')
})

test('the required check named test passes only when every shard passed', () => {
  const gate = job('test')
  assert.match(gate, /^    needs: shard$/m)
  assert.match(gate, /^    if: always\(\)$/m)
  assert.match(gate, /RESULT: \$\{\{ needs\.shard\.result \}\}/)
  const script = /- run: (.+)$/m.exec(gate)![1]!
  const passes = (result: string) => spawnSync('bash', ['-e', '-c', script], { env: { RESULT: result } }).status === 0
  assert.deepEqual(['success', 'failure', 'cancelled', 'skipped', ''].filter(passes), ['success'])
})
