import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'
import type { Settings } from '@anthropic-ai/claude-agent-sdk'
import { ownerLines } from '../core/messages.ts'

type Json = Record<string, unknown>
type Limits = Pick<Settings, 'deniedMcpServers' | 'allowedMcpServers' | 'availableModels' | 'skillOverrides' | 'hooks' | 'allowedHttpHookUrls' | 'httpHookAllowedEnvVars'> & { permissions?: NonNullable<Settings['permissions']> }
export type OwnerLimits = { folder: Limits; all: Limits }
type Source = { path: string; anchor: string; user?: true }

const RULES = ['deny', 'ask'], TEXT_LISTS = ['availableModels', 'allowedHttpHookUrls', 'httpHookAllowedEnvVars'], LISTS = ['deniedMcpServers', 'allowedMcpServers', ...TEXT_LISTS]
const RULE_SWITCHES: Json = { disableBypassPermissionsMode: 'disable', disableAutoMode: 'disable', blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true }
const SWITCHES: Json = {
  disableAutoMode: 'disable', disableBundledSkills: true, disableSkillShellExecution: true, disableWorkflows: true, enableWorkflows: false,
  disableArtifact: true, enableArtifact: false, disableAgentView: true, disableRemoteControl: true, disableClaudeAiConnectors: true,
}
const WIDER_MODES = ['acceptEdits', 'auto', 'bypassPermissions'], CLOSED_MODES = ['dontAsk', 'plan']

const isText = (v: unknown) => typeof v === 'string', isTexts = (v: unknown) => Array.isArray(v) && v.every(isText), isFlag = (v: unknown) => typeof v === 'boolean'
const isMap = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
const oneOf = (...all: string[]) => (v: unknown) => all.includes(v as string)
const HOOK_NEEDS: Record<string, string[]> = { command: ['command'], prompt: ['prompt'], agent: ['prompt'], http: ['url'], mcp_tool: ['server', 'tool'] }
const HOOK_FIELDS: Record<string, (v: unknown) => boolean> = {
  command: isText, prompt: isText, url: v => isText(v) && URL.canParse(v as string), server: isText, tool: isText, if: isText, model: isText, statusMessage: isText, args: isTexts, allowedEnvVars: isTexts,
  headers: v => isMap(v) && Object.values(v as Json).every(isText), input: isMap, timeout: v => typeof v === 'number' && v > 0,
  once: isFlag, async: isFlag, asyncRewake: isFlag, continueOnBlock: isFlag, shell: oneOf('bash', 'powershell'), onFailure: oneOf('continue', 'block'),
}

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
  if (TEXT_LISTS.includes(name) && !v.every(isText)) throw new Error(`${name} holds an entry that is not text`)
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

function guard(v: unknown, anchor: string) {
  const hook = record(v, 'a PreToolUse hook'), needs = HOOK_NEEDS[hook.type as string]
  const wrong = needs ? Object.entries(HOOK_FIELDS).find(([name, fits]) => hook[name] === undefined ? needs.includes(name) : !fits(hook[name]))?.[0] : 'type'
  if (wrong) throw new Error(`a PreToolUse hook has no valid ${wrong}`)
  return hook.if === undefined ? hook : { ...hook, if: placed(hook.if, anchor) }
}

const guards = (settings: Json, anchor: string) => list(record(settings.hooks, 'hooks'), 'PreToolUse').map(v => {
  const group = record(v, 'a PreToolUse entry')
  if (group.matcher !== undefined && !isText(group.matcher)) throw new Error('a PreToolUse matcher is not text')
  return { ...group, hooks: list(group, 'hooks').map(hook => guard(hook, anchor)) }
})

function hidden(settings: Json) {
  const skills = Object.entries(record(settings.skillOverrides, 'skillOverrides'))
  if (!skills.every(([, v]) => oneOf('on', 'name-only', 'user-invocable-only', 'off')(v))) throw new Error('skillOverrides holds an unknown value')
  return skills.filter(([, v]) => v !== 'on')
}

function limitsOf({ path, anchor, user }: Source, home: string) {
  try {
    const text = read(path), settings = record(parsed(text), 'the file'), rules = record(settings.permissions, 'permissions')
    return {
      settings, rules, user, guards: guards(settings, anchor),
      ruleLists: RULES.map(name => list(rules, name).filter(r => !carvesOut(r)).map(r => placed(r, anchor))),
      lists: LISTS.map(name => settings[name] === undefined ? undefined : list(settings, name)),
      skills: hidden(settings),
    }
  } catch (e) { throw new Error(`cannot read ${path.replace(home, '~')}: ${(e as Error).message}. It may hold limits, so a kagelet that takes handed work does not start`) }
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
  const PreToolUse = unique(files.flatMap(f => f.guards))
  const skillOverrides = Object.fromEntries(files.flatMap(f => f.skills))
  return {
    ...Object.keys(permissions).length && { permissions },
    ...Object.fromEntries(LISTS.flatMap((name, i) => { const said = files.flatMap(f => f.lists[i] ? [f.lists[i]] : []); return said.length ? [[name, unique(said.flat())]] : [] })),
    ...shut(files.map(f => f.settings), SWITCHES),
    ...PreToolUse.length && { hooks: { PreToolUse } },
    ...Object.keys(skillOverrides).length && { skillOverrides },
  } as Limits
}

function rulesIn(path: string, name: 'deny' | 'ask') {
  try { return list(record(record(parsed(read(path)), 'the file').permissions, 'permissions'), name).filter(r => typeof r === 'string') } catch { return [] }
}

export function onlyTheseRules(cwd: string, said: { deny?: string[]; ask?: string[] }, env: { HOME?: string; CLAUDE_CONFIG_DIR?: string } = process.env): Settings {
  const home = env.HOME || homedir(), dir = env.CLAUDE_CONFIG_DIR || `${home}/.claude`
  const files = [{ path: `${dir}/settings.json`, anchor: dir }, ...folderSettings(cwd, home).map(path => ({ path, anchor: cwd }))]
  const all = (name: 'deny' | 'ask') => [...new Set([...Array.isArray(said[name]) ? said[name] : [], ...files.flatMap(f => rulesIn(f.path, name).filter(r => !carvesOut(r)).map(r => String(placed(r, f.anchor))))])]
  return { allowManagedPermissionRulesOnly: true, permissions: { deny: all('deny'), ask: all('ask') } }
}

export function ownerLimits(cwd: string, env: { HOME?: string; CLAUDE_CONFIG_DIR?: string } = process.env): OwnerLimits {
  const home = env.HOME || homedir(), dir = env.CLAUDE_CONFIG_DIR || `${home}/.claude`
  const user = limitsOf({ path: `${dir}/settings.json`, anchor: dir, user: true }, home)
  const folder = folderSettings(cwd, home).map(path => limitsOf({ path, anchor: cwd }, home))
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
