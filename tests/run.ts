import { spawn } from 'node:child_process'
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pick } from './shard.ts'

const args = process.argv.slice(2)
const limit = Number(args.find(a => a.startsWith('--limit='))?.slice(8) ?? 300) * 1000
const found = [...new Set(args.filter(a => !a.startsWith('--')).flatMap(g => globSync(g)))].sort()
const files = pick(found, args.find(a => a.startsWith('--shard='))?.slice(8))
if (!files.length) { console.error('no test files match'); process.exit(1) }

const scratch = mkdtempSync(join(tmpdir(), 'kr-'))
const noRealNpm = join(scratch, 'no-real-npm')
mkdirSync(noRealNpm)
writeFileSync(join(noRealNpm, 'npm'), `#!/bin/sh\necho "a test reached the real npm: npm $* in $(pwd)" >&2\necho "$(pwd): npm $*" >> '${join(scratch, 'npm-reached')}'\nexit 97\n`, { mode: 0o755 })

type Result = { file: string; code: number | null; ms: number; out: string; killed: boolean }
const runOne = (file: string) => new Promise<Result>(done => {
  const start = Date.now()
  const { NODE_TEST_CONTEXT: _, ...rest } = process.env
  const env = { ...rest, TMPDIR: scratch, PATH: `${noRealNpm}:${rest.PATH}` }
  const child = spawn(process.execPath, ['--test', `--test-timeout=${limit}`, file], { stdio: ['ignore', 'pipe', 'pipe'], env, detached: true })
  let out = ''
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { out += d })
  let killed = false
  const timer = setTimeout(() => { killed = true; try { process.kill(-child.pid!, 'SIGKILL') } catch {} }, limit)
  child.on('close', code => { clearTimeout(timer); done({ file, code, ms: Date.now() - start, out, killed }) })
})

const queue = [...files]
const failed: Result[] = []
let pass = 0
const worker = async () => {
  for (let f = queue.shift(); f; f = queue.shift()) {
    const r = await runOne(f)
    if (r.code === 0 && !r.killed) { pass++; console.log(`ok    ${r.file} (${(r.ms / 1000).toFixed(1)} s)`); continue }
    failed.push(r)
    console.log(r.killed ? `KILL  ${r.file}: still running after ${limit / 1000} s` : `FAIL  ${r.file}`)
    if (!r.killed) console.log(r.out)
  }
}
await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 1) }, worker))
const reached = existsSync(join(scratch, 'npm-reached')) ? readFileSync(join(scratch, 'npm-reached'), 'utf8').trim() : ''
rmSync(scratch, { recursive: true, force: true })
console.log(`\n${pass} files passed, ${failed.length} failed${failed.length ? `: ${failed.map(r => r.file).join(', ')}` : ''}`)
if (reached) console.log(`tests reached the real npm:\n${reached}`)
process.exit(failed.length || reached ? 1 : 0)
