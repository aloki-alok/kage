import type { CodingAgent } from '../core/coding-agents.ts'

export const AGENT_SIGNS: readonly (readonly [CodingAgent, readonly string[]])[] = [
  ['codex', ['CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_CI']],
  ['cursor', ['CURSOR_AGENT']],
  ['gemini', ['GEMINI_CLI']],
  ['opencode', ['OPENCODE']],
  ['claude-code', ['CLAUDECODE']],
  ['other', ['AI_AGENT']],
]

export function callingAgent(env: NodeJS.ProcessEnv = process.env): CodingAgent | undefined {
  if (env.KAGE_SESSION || env.KAGE_THREAD) return undefined
  return AGENT_SIGNS.find(([, names]) => names.some(name => env[name]))?.[0]
}
