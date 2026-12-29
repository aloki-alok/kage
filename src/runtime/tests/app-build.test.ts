import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir, uptime } from 'node:os'
import { join } from 'node:path'
import { buildAlone, codeOf, ensureAppBuilt, runNpm } from '../app-build.ts'

const sourceTree = () => {
  const root = mkdtempSync(join(tmpdir(), 'kage-app-build-')), app = join(root, 'app')
  mkdirSync(join(app, 'screens'), { recursive: true })
  mkdirSync(join(root, 'src', 'core'), { recursive: true })
  writeFileSync(join(root, 'src', 'core', 'app-contract.ts'), "export { MAIN_CHAT } from './conversations.ts'\nexport const APP_PORT = 1")
  writeFileSync(join(root, 'src', 'core', 'conversations.ts'), "export const MAIN_CHAT = 'main'")
  writeFileSync(join(app, 'package.json'), '{}')
  writeFileSync(join(app, 'package-lock.json'), '{}')
  writeFileSync(join(app, 'screens', 'home.tsx'), 'export {}')
  return app
}

const fakeNpm = (app: string, ok = true) => {
  const calls: string[] = []
  const run = (args: string[]) => {
    const step = args.filter(a => !a.startsWith('-')).join(' ')
    calls.push(step)
    if (!ok) return false
    if (step === 'ci') mkdirSync(join(app, 'node_modules'), { recursive: true })
    if (step === 'run build') { rmSync(join(app, 'dist'), { recursive: true, force: true }); mkdirSync(join(app, 'dist')); writeFileSync(join(app, 'dist', 'index.html'), '<html>') }
    return true
  }
  return { run, calls }
}

test('a fresh install has no built page, so the first kage app installs the app packages and builds it', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  assert.deepEqual(ensureAppBuilt(app, npm.run), { ready: true })
  assert.deepEqual(npm.calls, ['ci', 'run build'])
  assert.ok(existsSync(join(app, 'dist', 'index.html')))
})

test('the Mac app, which opens with a bare PATH and a Node without npm, still builds the page', () => {
  const app = sourceTree(), home = mkdtempSync(join(tmpdir(), 'kage-app-home-')), bin = join(home, '.local', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\n[ "$1" != run ] || { mkdir -p dist && echo built > dist/index.html; }\n')
  chmodSync(join(bin, 'npm'), 0o755)
  assert.deepEqual(ensureAppBuilt(app, runNpm(app, { HOME: home, PATH: '/usr/bin:/bin' }, join(home, 'node', 'bin'))), { ready: true })
  assert.equal(readFileSync(join(app, 'dist', 'index.html'), 'utf8'), 'built\n')
})

test('a page built from the same source is used as it is', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  assert.deepEqual(ensureAppBuilt(app, npm.run), { ready: true })
  assert.deepEqual(npm.calls, [])
})

test('an update that changes the app source builds the page again', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  writeFileSync(join(app, 'screens', 'home.tsx'), 'export const changed = 1')
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('an update that changes only the app contract, which the page bundles, builds the page again', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  writeFileSync(join(app, '..', 'src', 'core', 'app-contract.ts'), "export { MAIN_CHAT } from './conversations.ts'\nexport const APP_PORT = 2")
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('an update that changes only a file the app contract re-exports from builds the page again', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  writeFileSync(join(app, '..', 'src', 'core', 'conversations.ts'), "export const MAIN_CHAT = 'dm'")
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('imports in double quotes or loaded later with import() count too', () => {
  const app = sourceTree(), npm = fakeNpm(app), core = join(app, '..', 'src', 'core')
  writeFileSync(join(core, 'app-contract.ts'), 'export { MAIN_CHAT } from "./conversations.ts"\nexport const later = () => import("./later.ts")')
  writeFileSync(join(core, 'later.ts'), 'export const LATER = 1')
  ensureAppBuilt(app, npm.run)
  for (const file of ['conversations.ts', 'later.ts']) {
    npm.calls.length = 0
    writeFileSync(join(core, file), `export const changed = '${file}'`)
    ensureAppBuilt(app, npm.run)
    assert.deepEqual(npm.calls, ['ci', 'run build'], file)
  }
})

test('a path named only in a comment is skipped, and a side-effect import is followed', () => {
  const app = sourceTree(), npm = fakeNpm(app), core = join(app, '..', 'src', 'core')
  writeFileSync(join(core, 'app-contract.ts'), "import './setup.ts'\n// see import(\"./gone.ts\")\nexport const APP_PORT = 1")
  writeFileSync(join(core, 'setup.ts'), 'export {}')
  assert.deepEqual(ensureAppBuilt(app, npm.run), { ready: true })
  npm.calls.length = 0
  writeFileSync(join(core, 'setup.ts'), 'export const changed = 1')
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('a new app screen builds the page again', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  writeFileSync(join(app, 'screens', 'jobs.tsx'), 'export {}')
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('a renamed app file with the same content builds the page again', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  renameSync(join(app, 'screens', 'home.tsx'), join(app, 'screens', 'start.tsx'))
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('a shell with NODE_ENV=production still installs the build tools', () => {
  const app = sourceTree(), seen: string[][] = []
  ensureAppBuilt(app, args => { seen.push(args); return false })
  assert.ok(seen[0]!.includes('--include=dev'))
})

test('the installed packages and the built page do not count as source', () => {
  const app = sourceTree(), npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  npm.calls.length = 0
  writeFileSync(join(app, 'node_modules', 'extra.js'), '')
  writeFileSync(join(app, 'dist', 'extra.js'), '')
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, [])
})

test('a failed build says which step failed and builds again next time', () => {
  const app = sourceTree()
  const failed = ensureAppBuilt(app, fakeNpm(app, false).run)
  assert.ok('failed' in failed && failed.failed.includes('npm ci'))
  const npm = fakeNpm(app)
  ensureAppBuilt(app, npm.run)
  assert.deepEqual(npm.calls, ['ci', 'run build'])
})

test('a copy with only the built page, as in the Mac app, is served as it is and never built', () => {
  const app = join(mkdtempSync(join(tmpdir(), 'kage-app-build-')), 'app')
  mkdirSync(join(app, 'dist'), { recursive: true })
  writeFileSync(join(app, 'dist', 'index.html'), '<html>')
  const npm = fakeNpm(app)
  assert.deepEqual(ensureAppBuilt(app, npm.run), { ready: true })
  assert.deepEqual(npm.calls, [])
})

test('a changed file anywhere behind the server gives new code, and an unrelated file does not', () => {
  const root = join(sourceTree(), '..'), entry = join(root, 'src', 'core', 'app-contract.ts'), before = codeOf(entry)
  writeFileSync(join(root, 'src', 'core', 'unrelated.ts'), 'export {}')
  assert.equal(codeOf(entry), before)
  writeFileSync(join(root, 'src', 'core', 'conversations.ts'), "export const MAIN_CHAT = 'other'")
  assert.notEqual(codeOf(entry), before)
})

const buildScript = (dir: string, holdMs: number) => `const { buildAlone } = await import('${new URL('../app-build.ts', import.meta.url).href}'); const { appendFileSync } = await import('node:fs')
await buildAlone(${JSON.stringify(join(dir, 'app.build'))}, () => { appendFileSync(${JSON.stringify(join(dir, 'log'))}, 'in '); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${holdMs}); appendFileSync(${JSON.stringify(join(dir, 'log'))}, 'out ') }, { everyMs: 5, waiting: () => console.log('waits') })`
const startBuild = (dir: string, holdMs: number) => new Promise<string>(done => { execFile(process.execPath, ['--input-type=module', '-e', buildScript(dir, holdMs)], (_, out) => done(out)) })

test('starts at the same moment build one after the other, however long a build holds its process', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-build-lock-'))
  const said = await Promise.all([startBuild(dir, 1_500), startBuild(dir, 1_500), startBuild(dir, 1_500)])
  assert.equal(readFileSync(join(dir, 'log'), 'utf8'), 'in out in out in out ')
  assert.deepEqual(said.sort(), ['', 'waits\n', 'waits\n'])
  assert.equal(existsSync(join(dir, 'app.build')), false)
})

test('a lock whose build was killed, or that is older than the last start of the computer, holds nobody up', async () => {
  for (const [holder, at] of [['999999', Date.now()], [String(process.pid), Date.now() - uptime() * 1000 - 60_000]] as const) {
    const dir = mkdtempSync(join(tmpdir(), 'kage-build-stale-')), lock = join(dir, 'app.build')
    writeFileSync(lock, holder)
    utimesSync(lock, at / 1000, at / 1000)
    assert.equal(await startBuild(dir, 1), '')
    assert.equal(readFileSync(join(dir, 'log'), 'utf8'), 'in out ')
  }
})

test('a lock file that was made this moment and is still empty is not taken for an abandoned one', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-build-empty-')), lock = join(dir, 'app.build')
  writeFileSync(lock, '')
  await assert.rejects(buildAlone(lock, () => 1, { everyMs: 5, waitMs: 60 }), /did not end/)
  utimesSync(lock, Date.now() / 1000 - 30, Date.now() / 1000 - 30)
  assert.equal(await buildAlone(lock, () => 1, { everyMs: 5 }), 1)
})

test('a build that never ends is given up on after the wait, and a folder with no write access builds without a lock', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kage-build-hung-')), lock = join(dir, 'app.build')
  writeFileSync(lock, String(process.pid))
  await assert.rejects(buildAlone(lock, () => 1, { everyMs: 5, waitMs: 60 }), /did not end/)
  chmodSync(dir, 0o500)
  try { assert.equal(await buildAlone(join(dir, 'other'), () => 'built'), 'built') } finally { chmodSync(dir, 0o700) }
})
