import { findClaude } from '../runtime/claude-bin.ts'

const found = () => {
  const claude = findClaude()
  if (!claude) throw new Error('no claude program on the PATH or in the packages')
  return claude
}

export const loadSdk = () => (async () => ({
  lib: await import('@anthropic-ai/claude-agent-sdk'),
  claude: found(),
}))().catch((e: Error) => {
  console.error(`Agent SDK not usable (${e.message}), so threads open as tmux panes. Run npm ci, then restart.`)
  return undefined
})

export const sdkSessionOptions = (o: { code: string; ownMemory: string; pluginsOff?: string[] | null; claude: string }) => ({
  cwd: process.cwd(),
  settingSources: ['user', 'project', 'local'] as ('user' | 'project' | 'local')[],
  plugins: [{ type: 'local' as const, path: o.code }],
  settings: { autoMemoryDirectory: o.ownMemory, ...o.pluginsOff?.length && { enabledPlugins: Object.fromEntries(o.pluginsOff.map(p => [p, false])) } },
  pathToClaudeCodeExecutable: o.claude,
})
