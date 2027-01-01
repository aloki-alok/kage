import { AGENT_SIGNS } from '../calling-agent.ts'

export const OWN_TERMINAL: Record<string, string> = Object.fromEntries(AGENT_SIGNS.flatMap(([, names]) => names.map(name => [name, ''])))
