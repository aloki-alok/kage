import type { Permission } from './app-contract.ts'
import { toolName } from './transcript.ts'
import type { TrustLine } from './trust.ts'

const STEPS: Record<string, (reach: string) => string> = {
  'prod-read': reach => `Read production: ${reach}`,
  'site-read': reach => `Read the site ${reach}`,
  'repo-read': reach => `Read the code in ${reach}`,
  step: reach => `Run the step ${reach}`,
}

type Grants = {
  lines: readonly TrustLine[]
  allowed: readonly { name: string; command: string }[]
  standing: Readonly<Record<string, number>>
  relay: readonly string[]
  shared: readonly string[]
  teammateDb: readonly string[]
  claude: readonly string[]
  times: Readonly<Record<string, number>>
  placeOf: (key: string) => string
}

function named(tool: string): { words: string; tool?: string } {
  const m = /^mcp__(.+?)(?:__(.+))?$/.exec(tool)
  if (!m) return { words: tool }
  const spaced = m[1]!.replace(/^claude_ai_/, '').replace(/[_-]+/g, ' '), server = spaced[0]!.toUpperCase() + spaced.slice(1)
  return { words: !m[2] || m[2] === '*' ? `every ${server} tool` : `${server}: ${toolName(tool)}`, tool }
}

function phrased(name: string, say: (words: string) => string): { what: string; tool?: string } {
  const { words, tool } = named(name)
  return { what: say(words), ...(tool ? { tool } : {}) }
}

const set = (id: string, said: { what: string; tool?: string }, file: string): Permission => ({ id, ...said, source: `Set in ${file}`, config: true })

export function permissionRows(g: Grants): Permission[] {
  const given = (id: string) => g.times[id] === undefined ? {} : { at: g.times[id] }
  return [
    ...g.lines.filter(l => l.state === 'live' && l.answer === 'yes' && !l.once).map(l => ({
      id: `trust:${l.id}`, what: STEPS[l.kind]?.(l.reach) ?? `${l.kind}: ${l.reach}`, who: l.who, at: Date.parse(l.at),
      source: l.link === 'kage trust add' ? 'Added in the terminal' : 'Your yes in a chat',
    })),
    ...g.allowed.map(a => ({ id: `kagelet:${a.name}:${a.command}`, what: `${a.name} can run ${a.command}`, source: `In the job file of ${a.name}`, ...given(`kagelet:${a.name}:${a.command}`) })),
    ...Object.entries(g.standing).map(([tool, at]) => ({ id: `tool:${tool}`, ...phrased(tool, w => `Automations can use ${w} without asking`), source: 'Your approval', at })),
    ...g.relay.map(key => ({ id: `relay:${key}`, what: `${key.includes(':') ? `One thread in ${g.placeOf(key)}` : g.placeOf(key)} can open server connections`, source: 'Added in the terminal', ...given(`relay:${key}`) })),
    ...g.shared.map(tool => set(`config:shared:${tool}`, phrased(tool, w => `Teammates’ tasks can use ${w}`), 'config.json, sharedTools')),
    ...g.teammateDb.map(route => set(`config:db:${route}`, { what: `Teammates’ tasks can read the ${route} database` }, 'config.json, dbRead.teammateRoutes')),
    ...g.claude.map(rule => set(`config:claude:${rule}`, phrased(rule, w => `Claude Code runs ${w} without asking`), 'your Claude Code settings.json, permissions.allow')),
  ]
}
