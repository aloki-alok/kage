import type { Permission } from './app-contract.ts'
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

const set = (id: string, what: string, file: string): Permission => ({ id, what, source: `Set in ${file}`, config: true })

export function permissionRows(g: Grants): Permission[] {
  const given = (id: string) => g.times[id] === undefined ? {} : { at: g.times[id] }
  return [
    ...g.lines.filter(l => l.state === 'live' && l.answer === 'yes' && !l.once).map(l => ({
      id: `trust:${l.id}`, what: STEPS[l.kind]?.(l.reach) ?? `${l.kind}: ${l.reach}`, who: l.who, at: Date.parse(l.at),
      source: l.link === 'kage trust add' ? 'Added with kage trust add' : 'Your yes in a chat',
    })),
    ...g.allowed.map(a => ({ id: `kagelet:${a.name}:${a.command}`, what: `${a.name} can run ${a.command}`, source: `In the job file of ${a.name}`, ...given(`kagelet:${a.name}:${a.command}`) })),
    ...Object.entries(g.standing).map(([tool, at]) => ({ id: `tool:${tool}`, what: `Automations can use ${tool} without asking`, source: 'Your approval', at })),
    ...g.relay.map(key => ({ id: `relay:${key}`, what: `${key.includes(':') ? `One thread in ${g.placeOf(key)}` : g.placeOf(key)} can open server connections`, source: 'Added with kage relay allow', ...given(`relay:${key}`) })),
    ...g.shared.map(tool => set(`config:shared:${tool}`, `Teammates’ tasks can use ${tool}`, 'config.json, sharedTools')),
    ...g.teammateDb.map(route => set(`config:db:${route}`, `Teammates’ tasks can read the ${route} database`, 'config.json, dbRead.teammateRoutes')),
    ...g.claude.map(rule => set(`config:claude:${rule}`, `Claude Code runs ${rule} without asking`, 'your Claude Code settings.json, permissions.allow')),
  ]
}
