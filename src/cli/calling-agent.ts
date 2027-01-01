import { agentName, type CodingAgent } from '../core/coding-agents.ts'

export const AGENT_SIGNS: readonly (readonly [CodingAgent, readonly string[]])[] = [
  ['codex', ['CODEX_THREAD_ID', 'CODEX_SANDBOX', 'CODEX_CI']],
  ['cursor', ['CURSOR_AGENT']],
  ['gemini', ['GEMINI_CLI']],
  ['opencode', ['OPENCODE']],
  ['claude-code', ['CLAUDECODE']],
  ['other', ['AI_AGENT']],
]

const signsIn = (env: NodeJS.ProcessEnv) => env.KAGE_SESSION || env.KAGE_THREAD ? [] : AGENT_SIGNS.flatMap(([agent, names]) => names.filter(name => env[name]).map(name => ({ agent, name })))

export const callingAgent = (env: NodeJS.ProcessEnv = process.env): CodingAgent | undefined => signsIn(env)[0]?.agent
export function whyAgent(env: NodeJS.ProcessEnv = process.env) {
  const [sign] = signsIn(env)
  return sign ? `Kage takes this shell as ${agentName(sign.agent)}, because ${sign.name} is set here. If you typed this yourself, open a new terminal window and run it there.` : ''
}
