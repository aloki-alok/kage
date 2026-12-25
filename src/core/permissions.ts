import { createHash } from 'node:crypto'
import type { Permission } from './app-contract.ts'
import { ALL, DB_READ } from './access.ts'
import { toolName } from './transcript.ts'
import { reachForm, type TrustLine } from './trust.ts'

const STEPS: Record<string, (reach: string) => string> = {
  'prod-read': reach => `Read production: ${reach}`,
  'site-read': reach => `Read the site ${reach}`,
  'repo-read': reach => `Read the code in ${reach}`,
  step: reach => `Run the step ${reach}`,
}

const ON_GITHUB = { approve: 'Kage approves pull requests that pass your policy', fix: 'Kage pushes fixes to your stuck pull requests' }

export type ClaudeRule = { rule: string; file: string }
type AskList = 'people' | 'owners'
export type Grants = {
  lines: readonly TrustLine[]
  allowed: readonly { name: string; command: string }[]
  held: readonly { name: string; tools: readonly string[] }[]
  asks: readonly { name: string; list: AskList; id: string }[]
  measured: readonly { of: 'kagelet' | 'job'; name: string; command: string; inFile: boolean }[]
  standing: Readonly<Record<string, number>>
  relay: readonly string[]
  shared: readonly string[]
  teammateDb: readonly string[]
  trusted: readonly string[]
  apps: readonly string[]
  github: readonly ('approve' | 'fix')[]
  claude: readonly ClaudeRule[]
  times: Readonly<Record<string, number>>
  placeOf: (key: string) => string
}

export type Revoke =
  | { kind: 'trust'; ids: string[] }
  | { kind: 'allow'; name: string; command: string }
  | { kind: 'tool'; tool: string }
  | { kind: 'ask'; name: string; list: AskList; id: string }
  | { kind: 'measure'; of: 'kagelet' | 'job'; name: string }
  | { kind: 'relay'; key: string }

export type Listed = { row: Permission; revoke?: Revoke; noted?: string }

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

const set = (id: string, said: { what: string; tool?: string; who?: string }, where: string): Listed => ({ row: { id, ...said, source: `Set in ${where}`, config: true } })

const grouped = <T>(items: readonly T[], keyOf: (item: T) => string): T[][] => {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(keyOf(item), [...groups.get(keyOf(item)) ?? [], item])
  return [...groups.values()]
}

function yesRows(lines: readonly TrustLine[]): Listed[] {
  const live = lines.filter(l => l.state === 'live' && l.answer === 'yes' && !l.once)
  return grouped(live, l => JSON.stringify([l.who, l.kind, reachForm(l.kind, l.reach) ?? l.reach])).map(same => {
    const l = same.at(-1)!
    return {
      row: { id: `trust:${same[0]!.id}`, what: STEPS[l.kind]?.(l.reach) ?? `${l.kind}: ${l.reach}`, who: l.who, at: Date.parse(l.at), source: l.link === 'kage trust add' ? 'Added in the terminal' : 'Your yes in a chat' },
      revoke: { kind: 'trust', ids: same.map(x => x.id) },
    }
  })
}

const can = (tool: string, who: string): { what: string; tool?: string } => {
  if (tool === DB_READ) return { what: `${who} can read the database` }
  if (tool === ALL) return { what: `${who} can use any built-in tool, the shell included, without asking` }
  return phrased(tool, w => `${who} can use ${w} without asking`)
}

function toolRows(g: Grants): Listed[] {
  const tools = [...new Set([...Object.keys(g.standing), ...g.held.flatMap(h => h.tools)])]
  return tools.map(tool => {
    const holders = g.held.filter(h => h.tools.includes(tool)).map(h => h.name).join(', ')
    const at = g.standing[tool]
    const said = at === undefined ? { ...can(tool, holders), source: `In the job file of ${holders}` } : { ...can(tool, 'Automations'), source: 'Your approval', at }
    return { row: { id: `tool:${tool}`, ...said }, revoke: { kind: 'tool', tool } }
  })
}

const shortOf = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

function kageletRows(g: Grants): Listed[] {
  const inJob = (name: string) => `the job file of ${name}`
  return [
    ...grouped(g.allowed, a => `${a.name}:${a.command}`).map(([a]): Listed => ({
      row: { id: `kagelet:${a!.name}:${shortOf(a!.command)}`, what: `${a!.name} can run ${a!.command}`, source: `In ${inJob(a!.name)}` },
      revoke: { kind: 'allow', name: a!.name, command: a!.command }, noted: `kagelet:${a!.name}:${a!.command}`,
    })),
    ...grouped(g.asks, a => `${a.list}:${a.name}:${a.id}`).map(([a]): Listed => ({
      row: { id: `ask:${a!.list}:${a!.name}:${a!.id}`, what: a!.list === 'people' ? `Can ask ${a!.name} to run` : `Owns ${a!.name}`, who: a!.id, source: `In ${inJob(a!.name)}` },
      revoke: { kind: 'ask', name: a!.name, list: a!.list, id: a!.id },
    })),
    ...g.measured.map((m): Listed => {
      const id = `measure:${m.of}:${m.name}`, what = `${m.of === 'job' ? `Job ${m.name}` : m.name} runs ${m.command} on a schedule`
      return m.inFile ? set(id, { what }, inJob(m.name)) : { row: { id, what, source: 'Your approval' }, revoke: { kind: 'measure', of: m.of, name: m.name } }
    }),
  ]
}

function settingRows(g: Grants): Listed[] {
  return [
    ...[...new Set(g.shared)].map(tool => set(`config:shared:${tool}`, phrased(tool, w => `Teammates’ tasks can use ${w}`), 'config.json, sharedTools')),
    ...[...new Set(g.teammateDb)].map(route => set(`config:db:${route}`, { what: `Teammates’ tasks can read the ${route} database` }, 'config.json, dbRead.teammateRoutes')),
    ...[...new Set(g.trusted)].map(who => set(`config:trusted:${who}`, { what: 'Trusted teammate', who }, 'config.json, people.teammates')),
    ...[...new Set(g.apps)].map(app => set(`config:app:${app}`, { what: `Trusted app ${app} can give Kage tasks` }, 'config.json, people.agents')),
    ...g.github.map(may => set(`config:github:${may}`, { what: ON_GITHUB[may] }, `config.json, connectors.github.${may}`)),
    ...grouped(g.claude, c => c.rule).map(same => set(`config:claude:${same[0]!.rule}`, phrased(same[0]!.rule, w => `Claude Code runs ${w} without asking`), `${[...new Set(same.map(c => c.file))].join(' and ')}, permissions.allow`)),
  ]
}

export function permissionRows(g: Grants): Listed[] {
  const relay = g.relay.map((key): Listed => ({
    row: { id: `relay:${key}`, what: `${key.includes(':') ? `One thread in ${g.placeOf(key)}` : g.placeOf(key)} can open server connections`, source: 'Added in the terminal' },
    revoke: { kind: 'relay', key }, noted: `relay:${key}`,
  }))
  return [...yesRows(g.lines), ...toolRows(g), ...kageletRows(g), ...relay, ...settingRows(g)].map(l => {
    const at = l.noted === undefined ? undefined : g.times[l.noted]
    return at === undefined ? l : { ...l, row: { ...l.row, at } }
  })
}
