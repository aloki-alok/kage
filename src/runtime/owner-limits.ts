import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import type { Settings } from '@anthropic-ai/claude-agent-sdk'
import { ownerLines } from '../core/messages.ts'

type Json = Record<string, unknown>
type Limits = Pick<Settings, 'deniedMcpServers' | 'allowedMcpServers' | 'availableModels' | 'skillOverrides'> & { permissions?: NonNullable<Settings['permissions']> }
export type OwnerLimits = { folder: Limits; all: Limits }
type Source = { path: string; anchor: string; user?: true }

const RULES = ['deny', 'ask'], LISTS = ['deniedMcpServers', 'allowedMcpServers', 'availableModels']
const RULE_SWITCHES: Json = { disableBypassPermissionsMode: 'disable', disableAutoMode: 'disable', blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true }
const SWITCHES: Json = {
  disableAutoMode: 'disable', disableBundledSkills: true, disableSkillShellExecution: true, disableWorkflows: true, enableWorkflows: false,
  disableArtifact: true, enableArtifact: false, disableAgentView: true, disableRemoteControl: true, disableClaudeAiConnectors: true,
}
const WIDER_MODES = ['acceptEdits', 'auto', 'bypassPermissions'], CLOSED_MODES = ['dontAsk', 'plan']

const read = (path: string) => {
  try { return readFileSync(path, 'utf8').replace(/^\uFEFF/, '') } catch (e) {
    if (['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '')) return ''
    throw e
  }
}
const parsed = (text: string): unknown => {
  try { return text.trim() ? JSON.parse(text) : {} } catch { throw new Error('it is not valid JSON') }
}
const record = (v: unknown, name: string): Json => {
  if (v === undefined) return {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${name} is not an object`)
  return v as Json
}
const list = (o: Json, name: string): unknown[] => {
  const v = o[name] ?? []
  if (!Array.isArray(v)) throw new Error(`${name} is not a list`)
  return v
}

function mainCheckout(cwd: string) {
  let dir = resolve(cwd)
  while (!existsSync(`${dir}/.git`)) {
    if (dir === dirname(dir)) return undefined
    dir = dirname(dir)
  }
  if (statSync(`${dir}/.git`).isDirectory()) return dir
  const linked = resolve(dir, /^gitdir: (.+)$/m.exec(read(`${dir}/.git`))?.[1] ?? '.'), common = read(`${linked}/commondir`).trim()
  return common ? dirname(resolve(linked, common)) : dir
}

export function folderSettings(cwd: string, home: string) {
  const root = mainCheckout(cwd), roots = [...new Set([root && root !== resolve(home) ? root : cwd, cwd])]
  return [`${cwd}/.claude/settings.json`, ...roots.map(at => `${at}/.claude/settings.local.json`)]
}

const placed = (rule: unknown, anchor: string) => typeof rule === 'string' ? rule.replace(/^(Read|Edit|Write|NotebookEdit|Glob|Grep|LSP)\(\/(?!\/)/, `$1(/${anchor}/`) : rule
const carvesOut = (rule: unknown) => typeof rule === 'string' && /^\w+\(\s*!/.test(rule)

function limitsOf({ path, anchor, user }: Source) {
  try {
    const text = read(path), settings = record(parsed(text), 'the file'), rules = record(settings.permissions, 'permissions')
    return {
      settings, rules, user,
      ruleLists: RULES.map(name => list(rules, name).filter(r => !carvesOut(r)).map(r => placed(r, anchor))),
      lists: LISTS.map(name => settings[name] === undefined ? undefined : list(settings, name)),
      skills: Object.entries(record(settings.skillOverrides, 'skillOverrides')).filter(([, v]) => v !== 'on'),
    }
  } catch (e) { throw new Error(`cannot read ${path}: ${(e as Error).message}. It may hold limits, so a kagelet that takes handed work does not start`) }
}

const unique = (all: unknown[]) => [...new Map(all.map(x => [JSON.stringify(x), x])).values()]
const shut = (files: Json[], switches: Json) => Object.fromEntries(Object.entries(switches).filter(([name, value]) => files.some(f => f[name] === value)))

function merged(files: ReturnType<typeof limitsOf>[]): Limits {
  const rules = files.map(f => f.rules), mode = rules.map(r => r.defaultMode).filter(m => m !== undefined && !WIDER_MODES.includes(m as string)).at(-1)
  const permissions = {
    ...Object.fromEntries(RULES.map((name, i) => [name, unique(files.flatMap(f => f.ruleLists[i]!))] as const).filter(([, all]) => all.length)),
    ...shut(rules, RULE_SWITCHES),
    ...files.some(f => f.user && f.rules.denyInsteadOfPrompting === true) && { denyInsteadOfPrompting: true },
    ...CLOSED_MODES.includes(mode as string) && { defaultMode: mode },
  }
  const skillOverrides = Object.fromEntries(files.flatMap(f => f.skills))
  return {
    ...Object.keys(permissions).length && { permissions },
    ...Object.fromEntries(LISTS.flatMap((name, i) => { const said = files.flatMap(f => f.lists[i] ? [f.lists[i]] : []); return said.length ? [[name, unique(said.flat())]] : [] })),
    ...shut(files.map(f => f.settings), SWITCHES),
    ...Object.keys(skillOverrides).length && { skillOverrides },
  } as Limits
}

export function ownerLimits(cwd: string, env: { HOME?: string; CLAUDE_CONFIG_DIR?: string } = process.env): OwnerLimits {
  const home = env.HOME || homedir(), dir = env.CLAUDE_CONFIG_DIR || `${home}/.claude`
  const user = limitsOf({ path: `${dir}/settings.json`, anchor: dir, user: true })
  const folder = folderSettings(cwd, home).map(path => limitsOf({ path, anchor: cwd }))
  return { folder: merged(folder), all: merged([user, ...folder]) }
}

export function limitsOrTell(limits: () => OwnerLimits, tell: (text: string) => void) {
  let told = ''
  return () => {
    try {
      const now = limits()
      told = ''
      return now
    } catch (e) {
      const why = (e as Error).message
      if (why !== told) tell(ownerLines.limitsUnread(why))
      told = why
      throw e
    }
  }
}
