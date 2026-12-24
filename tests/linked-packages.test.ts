import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, globSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureAppBuilt } from '../src/runtime/app-build.ts'
import { npmCi } from '../src/runtime/hub-log.ts'

const root = new URL('..', import.meta.url).pathname

function linked() {
  const dir = mkdtempSync(join(tmpdir(), 'kage-linked-')), shared = join(dir, 'shared'), project = join(dir, 'app')
  for (const d of [shared, project]) mkdirSync(d)
  writeFileSync(join(shared, 'kept'), '')
  symlinkSync(shared, join(project, 'node_modules'))
  return { dir, shared, project }
}

function emptyPackages(project: string) {
  const packages = join(project, 'node_modules')
  if (!existsSync(packages)) return
  for (const name of readdirSync(packages)) rmSync(join(packages, name), { recursive: true })
}

test('building the app page does not let npm empty a linked packages folder', () => {
  const { shared, project } = linked()
  writeFileSync(join(project, 'package.json'), '{}')
  mkdirSync(join(project, 'dist'))
  assert.deepEqual(ensureAppBuilt(project, args => (args[0] === 'ci' && emptyPackages(project), true)), { ready: true })
  assert.deepEqual(readdirSync(shared), ['kept'])
  assert.equal(lstatSync(join(project, 'node_modules'), { throwIfNoEntry: false }), undefined)
})

test('installing packages for an update or a stuck hub does not empty a linked packages folder', t => {
  const { dir, shared, project } = linked(), bin = join(dir, 'bin'), path = process.env.PATH
  mkdirSync(bin)
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\nrm -f node_modules/kept\n')
  chmodSync(join(bin, 'npm'), 0o755)
  process.env.PATH = `${bin}:${path}`
  t.after(() => { process.env.PATH = path })
  npmCi(project)
  assert.deepEqual(readdirSync(shared), ['kept'])
})

const RUNS_NPM_CI = /(^|&&|\|\||;|\{|\$\()\s*npm (--prefix \S+ )?ci\b/

function installSteps() {
  return globSync(['*.sh', 'desktop/*.sh'], { cwd: root }).sort().flatMap(file => {
    const lines = readFileSync(join(root, file), 'utf8').replace(/\\\n\s*/g, ' ').split('\n')
    return lines.flatMap((line, i) => {
      if (!RUNS_NPM_CI.test(line) || line.includes('$STAGE')) return []
      let first = i
      while (lines[first - 1]?.includes('node_modules')) first--
      return [{ file, step: lines.slice(first, i + 1).join('\n') }]
    })
  })
}

test('each script keeps a linked packages folder whole when it installs', async t => {
  const steps = installSteps()
  assert.deepEqual(steps.map(s => s.file), ['desktop/build.sh', 'install.sh', 'service.sh', 'setup.sh'])
  for (const { file, step } of steps) await t.test(file, () => {
    const { dir, shared, project } = linked(), bin = join(dir, 'bin'), ran = join(dir, 'ran')
    mkdirSync(bin)
    writeFileSync(join(bin, 'npm'), `#!/bin/sh\n[ "$1" = --prefix ] && cd "$2"\nrm -f node_modules/kept\necho ran >> '${ran}'\n`)
    chmodSync(join(bin, 'npm'), 0o755)
    writeFileSync(join(project, 'package-lock.json'), '{}')
    const script = `set -euo pipefail\n[ "$(command -v npm)" = "$FAKE/npm" ] || exit 99\ndie() { exit 1; }\n${step}\n`
    execFileSync('bash', ['--norc', '-c', script], { cwd: project, env: { PATH: `${bin}:/usr/bin:/bin`, FAKE: bin, ROOT: dir, DIR: project } })
    assert.equal(existsSync(ran), true)
    assert.deepEqual(readdirSync(shared), ['kept'])
  })
})
