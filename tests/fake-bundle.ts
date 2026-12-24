import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { prepare, type Prepare } from '../src/runtime/desktop-start.ts'
import { coreEnv } from '../src/runtime/service-run.ts'

const REPO = join(import.meta.dirname, '..')

export const put = (path: string, text: string, mode = 0o644) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  chmodSync(path, mode)
}

const FAKE_SERVICE_MANAGER = `#!/usr/bin/env bash
echo "$(basename "$0") $*" >> "$HOME/service-calls"
case "$*" in
  *"enable --now"*|*" start "*|*" restart "*|*bootstrap*|*kickstart*) [[ -f "$HOME/hub-stays-down" ]] || touch "$HOME/hub-up" ;;
  *show-user*) echo yes ;;
  *is-active*) [[ -f "$HOME/service-running" ]] || exit 3 ;;
  *print*) [[ -f "$HOME/service-running" ]] && echo "state = running" || exit 1 ;;
esac
exit 0
`

export function world(version = '1.0.0') {
  const root = mkdtempSync(join(tmpdir(), 'kage-install-'))
  const home = join(root, 'home'), bin = join(root, 'bin'), resources = join(root, 'Applications', 'Kage.app', 'Contents', 'Resources')
  const bundle = join(resources, 'kage'), support = join(home, 'Library', 'Application Support', 'Kage'), envFile = join(home, '.config', 'kage', 'env')
  process.on('exit', () => rmSync(root, { recursive: true, force: true }))
  mkdirSync(home, { recursive: true })
  for (const name of ['systemctl', 'launchctl', 'loginctl']) put(join(bin, name), FAKE_SERVICE_MANAGER, 0o755)
  put(join(bin, 'npm'), '#!/bin/sh\necho "npm $*" >> "$HOME/service-calls"\nexit 1\n', 0o755)
  put(join(bundle, 'package.json'), JSON.stringify({ version }))
  put(join(bundle, 'hub.ts'), 'hub')
  put(join(bundle, 'src', 'cli', 'app.ts'), 'app')
  put(join(bundle, 'node_modules', 'pkg', 'index.js'), 'export default 1')
  put(join(bundle, 'node_modules', '.package-lock.json'), '{}')
  utimesSync(join(bundle, 'node_modules', '.package-lock.json'), new Date(0), new Date(0))
  put(join(bundle, 'package-lock.json'), '{}')
  copyFileSync(join(REPO, 'service.sh'), join(bundle, 'service.sh'))
  chmodSync(join(bundle, 'service.sh'), 0o755)
  mkdirSync(join(resources, 'node', 'bin'), { recursive: true })
  symlinkSync(process.execPath, join(resources, 'node', 'bin', 'node'))
  const env = { HOME: home, PATH: `${bin}:${process.env.PATH}` }
  const found = spawnSync('sh', ['-c', 'for name in systemctl launchctl loginctl npm; do command -v $name; done'], { env, encoding: 'utf8' }).stdout.trim().split('\n')
  assert.deepEqual(found, ['systemctl', 'launchctl', 'loginctl', 'npm'].map(n => join(bin, n)), 'the fakes come first on PATH')
  put(join(bundle, 'src', 'cli', 'config.ts'), "if (process.argv[3] === 'name') console.log('kagetestonly')")
  for (const path of [env.PATH, coreEnv(join(support, 'current'), env).PATH!]) {
    const found = spawnSync('sh', ['-c', 'for name in systemctl launchctl loginctl npm; do command -v $name; done'], { env: { PATH: path }, encoding: 'utf8' }).stdout.trim().split('\n')
    assert.deepEqual(found, ['systemctl', 'launchctl', 'loginctl', 'npm'].map(n => join(bin, n)), 'the fakes come first on PATH')
  }
  const steps: string[] = []
  const opts = (more: Partial<Prepare> = {}): Prepare => ({
    bundle, support, envFile, env, waitMs: 1_000, say: s => steps.push(s),
    answers: async () => existsSync(join(home, 'hub-up')), locked: async () => false, ...more,
  })
  const calls = () => existsSync(join(home, 'service-calls')) ? readFileSync(join(home, 'service-calls'), 'utf8') : ''
  return { root, home, bin, bundle, resources, support, envFile, env, steps, calls, opts, open: (more: Partial<Prepare> = {}) => prepare(opts(more)) }
}

export type World = ReturnType<typeof world>

const darwin = process.platform === 'darwin'
const serviceFileName = (name: string) => darwin ? `dev.kage.hub.${name}.plist` : `kage-${name}.service`
const serviceDir = (w: World) => darwin ? join(w.home, 'Library', 'LaunchAgents') : join(w.home, '.config', 'systemd', 'user')

export const servicePath = (w: World, name = 'kagetestonly') => join(serviceDir(w), serviceFileName(name))
export const services = (w: World) => existsSync(serviceDir(w)) ? readdirSync(serviceDir(w)).sort() : []
export const onlyService = (...names: string[]) => names.map(serviceFileName).sort()
export const serviceFor = (hub: string) => darwin
  ? `<plist><dict><key>ProgramArguments</key><array><string>/usr/local/bin/node</string><string>${hub}</string></array></dict></plist>`
  : `ExecStart="/usr/local/bin/node" "${hub}"\n`

const timesCalled = (w: World, line: RegExp) => w.calls().split('\n').filter(said => line.test(said)).length
export const stopped = (w: World, name = 'kagetestonly') => timesCalled(w, darwin
  ? new RegExp(`^launchctl bootout \\S+/dev\\.kage\\.hub\\.${name}$`)
  : new RegExp(`^systemctl --user disable --now kage-${name}\\.service$`))
export const started = (w: World, name = 'kagetestonly') => timesCalled(w, darwin
  ? new RegExp(`^launchctl bootstrap \\S+ .*/dev\\.kage\\.hub\\.${name}\\.plist$`)
  : new RegExp(`^systemctl --user enable --now kage-${name}\\.service$`))
