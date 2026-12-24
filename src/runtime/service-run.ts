import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'

export type Env = Record<string, string | undefined>

const PASSED = ['HOME', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME', 'XDG_RUNTIME_DIR', 'CLAUDE_CONFIG_DIR', 'KAGE_ENV']

export function coreEnv(dir: string, env: Env, node = join(dir, 'node', 'bin')): Record<string, string> {
  const path = [node, ...(env.PATH ?? '/usr/bin:/bin:/usr/sbin:/sbin').split(':'), `${env.HOME}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin']
  return { ...Object.fromEntries(PASSED.flatMap(k => (env[k] ? [[k, env[k]]] : []))), PATH: [...new Set(path)].join(':') }
}

export function serviceRun(dir: string, command: string, env: Env, name?: string, node?: string) {
  return spawnSync(join(dir, 'service.sh'), [command], { env: { ...coreEnv(dir, env, node), ...name !== undefined && { KAGE_SERVICE_NAME: name } }, encoding: 'utf8', timeout: 60_000 })
}

export const bundledNode = (bundle: string) => join(dirname(bundle), 'node', 'bin')
