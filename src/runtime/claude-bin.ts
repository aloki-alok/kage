import { accessSync, constants, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

const runs = (file: string) => {
  try { accessSync(file, constants.X_OK); return statSync(file).isFile() } catch { return false }
}

const onPath = (env: NodeJS.ProcessEnv) => (env.PATH ?? '').split(':').filter(Boolean).map(dir => resolve(join(dir, 'claude'))).find(runs)

function inPackages(): string | undefined {
  const require = createRequire(import.meta.url), builds = process.platform === 'linux' ? ['', '-musl'] : ['']
  for (const build of builds) {
    try { return require.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}${build}/claude`) } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'MODULE_NOT_FOUND') throw e
    }
  }
}

export const findClaude = (env: NodeJS.ProcessEnv = process.env): string | undefined => onPath(env) ?? inPackages()

export const claudeBin = (env: NodeJS.ProcessEnv = process.env): string => findClaude(env) ?? 'claude'

export function claudeShell(env: NodeJS.ProcessEnv = process.env): string {
  const own = onPath(env) ? undefined : inPackages()
  return own ? `'${own}'` : 'claude'
}
