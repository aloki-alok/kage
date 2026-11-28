import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const run = (args: string[], env: NodeJS.ProcessEnv) => new Promise<{ code: number; out: string }>(res =>
  execFile(process.execPath, [new URL('../app.ts', import.meta.url).pathname, ...args], { env, encoding: 'utf8', timeout: 30_000 },
    (e, stdout, stderr) => res({ code: e ? Number(e.code ?? 1) : 0, out: stdout + stderr })))

test('kage app stop names the port fix when a program on the port never answers', async t => {
  const silent = createServer(() => {}).listen(0, '127.0.0.1')
  t.after(() => { silent.close() })
  await new Promise(r => silent.once('listening', r))
  const port = (silent.address() as AddressInfo).port
  const dir = mkdtempSync(join(tmpdir(), 'kage-app-cli-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, app: { port } }))
  writeFileSync(join(dir, 'owner.key'), 'c3'.repeat(32), { mode: 0o600 })
  const { KAGE_THREAD: _, KAGE_SESSION: __, KAGE_CLAUDE: ___, ...base } = process.env
  const r = await run(['stop'], { ...base, KAGE_ENV: join(dir, 'env'), NO_COLOR: '1' })
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, new RegExp(`Another program holds port ${port}\\. Run kage config set app\\.port`))
  assert.doesNotMatch(r.out, /TimeoutError|at async/)
})
