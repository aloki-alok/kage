import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readOnlyPlace } from '../src/core/install-plan.ts'
import { namesTerminal } from '../src/core/terminal-words.ts'
import { put, world, type World } from './fake-bundle.ts'

const current = (w: World) => join(w.support, 'current')
const versions = (w: World) => existsSync(join(w.support, 'versions')) ? readdirSync(join(w.support, 'versions')).sort() : []
const unit = (w: World) => join(w.home, '.config', 'systemd', 'user', 'kage-kagetestonly.service')
const plist = (w: World, name = 'kagetestonly') => join(w.home, 'Library', 'LaunchAgents', `dev.kage.hub.${name}.plist`)
const plistFor = (hub: string) => `<plist><dict><key>ProgramArguments</key><array><string>/usr/local/bin/node</string><string>${hub}</string></array></dict></plist>`
const serviceText = (w: World) => readFileSync(existsSync(unit(w)) ? unit(w) : plist(w), 'utf8')
const nothingInstalled = (w: World) => {
  assert.equal(existsSync(w.support), false)
  assert.equal(existsSync(w.envFile.replace(/env$/, 'config.json')), false)
  assert.equal(w.calls(), '')
}

describe('a terminal install always wins', () => {
  test('a checkout with its service is left exactly as it is', async () => {
    const w = world()
    put(join(w.home, 'code', 'hub.ts'), 'mine')
    put(plist(w), plistFor(join(w.home, 'code', 'hub.ts')))
    assert.deepEqual(await w.open(), { kind: 'terminal' })
    assert.equal(readFileSync(plist(w), 'utf8'), plistFor(join(w.home, 'code', 'hub.ts')))
    nothingInstalled(w)
  })
  test('a systemd service of a checkout under another name counts too', async () => {
    const w = world()
    put(join(w.home, 'code', 'hub.ts'), 'mine')
    put(join(w.home, '.config', 'systemd', 'user', 'kage-bob.service'), `ExecStart="/usr/bin/node" "${join(w.home, 'code', 'hub.ts')}"\n`)
    assert.deepEqual(await w.open(), { kind: 'terminal' })
    nothingInstalled(w)
  })
  test('a service file Kage cannot read, outside the app, is left alone', async () => {
    const w = world()
    put(plist(w), '<plist>my own wrapper</plist>')
    assert.deepEqual(await w.open(), { kind: 'terminal' })
    nothingInstalled(w)
  })
  for (const where of ['kage', 'elsewhere']) {
    test(`a usable checkout with no service (${where}) means nothing is installed`, async () => {
      const w = world()
      const checkout = join(w.home, where)
      put(join(checkout, 'src', 'cli', 'app.ts'), 'mine')
      mkdirSync(join(checkout, 'node_modules'), { recursive: true })
      const env = where === 'kage' ? w.env : { ...w.env, KAGE_HOME: checkout }
      assert.deepEqual(await w.open({ env }), { kind: 'terminal' })
      nothingInstalled(w)
    })
  }
  test('a hub that already answers, with no core of ours, is never joined by a second one', async () => {
    const w = world()
    put(join(w.home, 'hub-up'), '')
    assert.deepEqual(await w.open(), { kind: 'terminal' })
    nothingInstalled(w)
  })
  test('a service whose checkout is gone is taken over', async () => {
    const w = world()
    put(plist(w), plistFor(join(w.home, 'gone', 'hub.ts')))
    assert.equal((await w.open()).kind, 'core')
    assert.match(w.calls(), /enable --now|bootstrap/)
  })
})

test('the disk image and the read only copy of a new download install nothing', async () => {
  assert.equal(readOnlyPlace('/private/var/folders/ab/T/AppTranslocation/1-2/d/Kage.app/Contents/Resources/kage', () => true), true)
  assert.equal(readOnlyPlace('/Volumes/Kage/Kage.app/Contents/Resources/kage', () => false), true)
  assert.equal(readOnlyPlace('/Volumes/Extra/Applications/Kage.app/Contents/Resources/kage', () => true), false)
  assert.equal(readOnlyPlace('/Applications/Kage.app/Contents/Resources/kage', () => false), false)
  const w = world()
  const moved = join(w.root, 'AppTranslocation')
  renameSync(w.resources, moved)
  await assert.rejects(w.open({ bundle: join(moved, 'kage') }), { message: 'Move Kage to your Applications folder, then open it again.' })
  nothingInstalled(w)
})

describe('a clean computer', () => {
  test('gets the core, private settings and the service run from current', async () => {
    const w = world()
    const got = await w.open()
    assert.deepEqual(got, { kind: 'core', dir: current(w) })
    assert.equal(readlinkSync(current(w)), join('versions', '1.0.0'))
    assert.equal(readFileSync(join(current(w), 'hub.ts'), 'utf8'), 'hub')
    assert.ok(statSync(join(current(w), 'node', 'bin', 'node')).isFile())
    const config = w.envFile.replace(/env$/, 'config.json')
    assert.deepEqual(JSON.parse(readFileSync(config, 'utf8')), { version: 1 })
    assert.equal(statSync(config).mode & 0o777, 0o600)
    assert.ok(serviceText(w).includes(join(current(w), 'hub.ts')), serviceText(w))
    assert.ok(serviceText(w).includes(join(current(w), 'node', 'bin', 'node')), serviceText(w))
    assert.doesNotMatch(w.calls(), /npm/)
    assert.deepEqual(w.steps, ['Putting Kage in place', 'Starting Kage'])
    for (const step of w.steps) assert.equal(namesTerminal(step), false)
  })
  test('a second open changes nothing', async () => {
    const w = world()
    await w.open()
    const before = [w.calls(), serviceText(w), versions(w), lstatSync(current(w)).ino, statSync(join(current(w), 'hub.ts')).mtimeMs]
    w.steps.length = 0
    await w.open()
    assert.deepEqual([w.calls(), serviceText(w), versions(w), lstatSync(current(w)).ino, statSync(join(current(w), 'hub.ts')).mtimeMs], before)
    assert.deepEqual(w.steps, [])
  })
  for (const [name, file] of [['config', 'config.json'], ['older env file', 'env']] as const) {
    test(`an existing ${name} stays byte for byte and nothing is added beside it`, async () => {
      const w = world()
      const path = w.envFile.replace(/env$/, file), text = '{ "version":1,\n\n   "name": "kage" }'
      put(path, text, 0o640)
      await w.open()
      assert.equal(readFileSync(path, 'utf8'), text)
      assert.equal(statSync(path).mode & 0o777, 0o640)
      assert.deepEqual(readdirSync(join(w.home, '.config', 'kage')), [file])
    })
  }
})

const crashAt = (w: World, stage: string) => spawnSync(process.execPath, ['--input-type=module', '-e', `
  const { ensureCore } = await import(${JSON.stringify(new URL('../src/runtime/core-files.ts', import.meta.url).href)})
  ensureCore({ bundle: ${JSON.stringify(w.bundle)}, support: ${JSON.stringify(w.support)}, at: s => { if (s === ${JSON.stringify(stage)}) process.kill(process.pid, 'SIGKILL') } })
`], { encoding: 'utf8' })

describe('a crash in the middle leaves nothing half used', () => {
  for (const stage of ['copying', 'copied', 'checked', 'named']) {
    test(`killed when ${stage}, the next open finishes the job`, async () => {
      const w = world()
      const died = crashAt(w, stage)
      assert.equal(died.signal, 'SIGKILL', died.stderr)
      assert.equal(existsSync(current(w)), false)
      await w.open()
      assert.deepEqual(versions(w), ['1.0.0'])
      assert.equal(readFileSync(join(current(w), 'node_modules', 'pkg', 'index.js'), 'utf8'), 'export default 1')
    })
  }
})

describe('a copy that fails says so plainly and uses no half version', () => {
  const fails = async (cp: string, sentence: RegExp) => {
    const w = world()
    put(join(w.bin, 'cp'), `#!/bin/sh\nfor last; do :; done\nmkdir -p "$last"; echo half > "$last/hub.ts"\n${cp}\n`, 0o755)
    await assert.rejects(w.open(), (e: Error) => { assert.match(e.message, sentence); assert.equal(namesTerminal(e.message), false); return true })
    assert.equal(existsSync(current(w)), false)
    assert.deepEqual(versions(w), [])
    assert.equal(w.calls(), '')
    rmSync(join(w.bin, 'cp'))
    await w.open()
    assert.deepEqual(versions(w), ['1.0.0'])
  }
  test('a full disk', () => fails('echo "cp: write failed: No space left on device" >&2; exit 1', /out of disk space/))
  test('any other copy failure', () => fails('exit 1', /^Kage could not be put in place/))
  test('a copy that says it worked but left files out', () => fails('exit 0', /^Kage could not be put in place/))
  test('an app with a file missing from it', async () => {
    const w = world()
    rmSync(join(w.bundle, 'hub.ts'))
    await assert.rejects(w.open(), /copy of Kage is incomplete/)
    assert.equal(existsSync(current(w)), false)
  })
})

describe('repair', () => {
  const damage: [string, (w: World) => void][] = [
    ['a missing file', w => rmSync(join(current(w), 'node_modules', 'pkg', 'index.js'))],
    ['a cut file', w => truncateSync(join(current(w), 'hub.ts'), 1)],
    ['a dead current link', w => rmSync(join(w.support, 'versions'), { recursive: true })],
    ['no current link', w => rmSync(current(w))],
  ]
  for (const [name, harm] of damage) {
    test(`${name} is put right and the hub restarted`, async () => {
      const w = world()
      await w.open()
      harm(w)
      writeFileSync(join(w.home, 'service-calls'), '')
      rmSync(join(w.home, 'hub-up'))
      await w.open()
      assert.equal(readFileSync(join(current(w), 'hub.ts'), 'utf8'), 'hub')
      assert.equal(readFileSync(join(current(w), 'node_modules', 'pkg', 'index.js'), 'utf8'), 'export default 1')
      assert.deepEqual(versions(w), ['1.0.0'])
      assert.match(w.calls(), /start|enable|bootstrap/)
    })
  }
  test('a damaged core under a running hub is replaced and the hub restarted', async () => {
    const w = world()
    await w.open()
    rmSync(join(current(w), 'hub.ts'))
    writeFileSync(join(w.home, 'service-calls'), '')
    await w.open()
    assert.match(w.calls(), / restart |kickstart/)
  })
  test('a missing service is turned on again', async () => {
    const w = world()
    await w.open()
    rmSync(join(w.home, '.config', 'systemd'), { recursive: true, force: true })
    rmSync(join(w.home, 'Library', 'LaunchAgents'), { recursive: true, force: true })
    rmSync(join(w.home, 'hub-up'))
    await w.open()
    assert.ok(serviceText(w).includes(join(current(w), 'hub.ts')))
  })
  test('a stopped hub is started, not set up again', async () => {
    const w = world()
    await w.open()
    const before = serviceText(w)
    writeFileSync(join(w.home, 'service-calls'), '')
    rmSync(join(w.home, 'hub-up'))
    await w.open()
    assert.equal(serviceText(w), before)
    assert.match(w.calls(), / start |kickstart|bootstrap/)
    assert.doesNotMatch(w.calls(), /daemon-reload/)
  })
  test('a hub that stays down gives one plain sentence', async () => {
    const w = world()
    put(join(w.home, 'hub-stays-down'), '')
    await assert.rejects(w.open({ waitMs: 300 }), { message: 'Kage did not start. Press Try again.' })
  })
})

test('a newer app keeps the older core running and records that for the update step', async () => {
  const w = world()
  await w.open()
  put(join(w.bundle, 'package.json'), JSON.stringify({ version: '2.0.0' }))
  writeFileSync(join(w.home, 'service-calls'), '')
  await w.open()
  assert.deepEqual(versions(w), ['1.0.0'])
  assert.equal(w.calls(), '')
  assert.deepEqual(JSON.parse(readFileSync(join(w.support, 'waiting-version.json'), 'utf8')), { installed: '1.0.0', app: '2.0.0' })
  put(join(w.bundle, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  await w.open()
  assert.equal(existsSync(join(w.support, 'waiting-version.json')), false)
})

test('a note that cannot be written never keeps a working Kage shut', async () => {
  const w = world()
  await w.open()
  mkdirSync(join(w.support, 'waiting-version.json.new'))
  put(join(w.bundle, 'package.json'), JSON.stringify({ version: '2.0.0' }))
  assert.equal((await w.open()).kind, 'core')
})
