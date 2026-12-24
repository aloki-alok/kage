import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, globSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureAppBuilt } from '../src/runtime/app-build.ts'
import { npmCi } from '../src/runtime/hub-log.ts'

const root = new URL('..', import.meta.url).pathname

function linked() {
  const dir = mkdtempSync(join(tmpdir(), 'kage-linked-')), shared = join(dir, 'shared'), project = join(dir, 'project')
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

test('every script unlinks a linked packages folder before npm ci', () => {
  const sites = globSync(['*.sh', 'desktop/*.sh'], { cwd: root }).flatMap(file => {
    const lines = readFileSync(join(root, file), 'utf8').split('\n')
    return lines.flatMap((line, i) => (RUNS_NPM_CI.test(line) && !line.includes('$STAGE') ? [{ file, before: `${lines[i - 1]}\n${line.slice(0, line.search(/npm (--prefix \S+ )?ci\b/))}` }] : []))
  })
  assert.deepEqual(sites.map(s => s.file).sort(), ['desktop/build.sh', 'install.sh', 'service.sh', 'setup.sh'])
  assert.deepEqual(sites.filter(s => !/\[ ! -L \S*node_modules"? \]+ \|\| rm \S*node_modules/.test(s.before)).map(s => s.file), [])
})
