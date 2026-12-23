import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codeOf, ensureAppBuilt, portHolder } from '../app-build.ts'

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

test('a server left running from before an update is told apart from the current one and from another program', () => {
  assert.equal(portHolder('{"app":"kage-app-bridge","code":"new"}', 'new'), 'bridge')
  assert.equal(portHolder('{"app":"kage-app-bridge","code":"old"}', 'new'), 'old bridge')
  assert.equal(portHolder('{"app":"kage-app-bridge"}', 'new'), 'old bridge')
  assert.equal(portHolder('{"app":"something"}', 'new'), 'other')
  assert.equal(portHolder('<html>', 'new'), 'other')
  assert.equal(portHolder('null', 'new'), 'other')
})
