import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { folderSettings } from './owner-limits.ts'
import type { Lean } from './sdk-sessions.ts'

const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const json = (file: string) => { try { return record(JSON.parse(readFileSync(file, 'utf8'))) } catch { return {} } }
const text = (v: unknown) => typeof v === 'string' && v ? v : undefined

function folderServers(cwd: string, home: string, state: Record<string, unknown>, userSettings: Record<string, unknown>) {
  const own = record(record(state.projects)[cwd])
  const said = [userSettings, own, ...folderSettings(cwd, home).map(json)]
  const named = (list: string) => new Set(said.flatMap(s => Array.isArray(s[list]) ? s[list] as unknown[] : []))
  const all = said.some(s => s.enableAllProjectMcpServers === true), yes = named('enabledMcpjsonServers'), no = named('disabledMcpjsonServers')
  const shared = Object.entries(record(json(`${cwd}/.mcp.json`).mcpServers)).filter(([name]) => (all || yes.has(name)) && !no.has(name))
  return { ...Object.fromEntries(shared), ...record(own.mcpServers) }
}

export function ownerClaude(env: { HOME?: string; CLAUDE_CONFIG_DIR?: string } = process.env, cwd?: string): Lean {
  const dir = env.CLAUDE_CONFIG_DIR || `${env.HOME || homedir()}/.claude`
  const settings = json(`${dir}/settings.json`)
  const state = json(env.CLAUDE_CONFIG_DIR ? `${dir}/.claude.json` : `${env.HOME || homedir()}/.claude.json`)
  const mcp = { ...record(state.mcpServers), ...cwd && folderServers(cwd, env.HOME || homedir(), state, settings) }
  return { model: text(settings.model), effort: text(settings.effortLevel), mcp, permissions: record(settings.permissions) }
}

const rules = (file: string): string[] => {
  const allow = record(json(file).permissions).allow
  return Array.isArray(allow) ? allow.filter((v): v is string => typeof v === 'string') : []
}

export function claudeAllow(cwd: string, env: { HOME?: string; CLAUDE_CONFIG_DIR?: string } = process.env) {
  const own = (ownerClaude(env).permissions?.allow ?? []) as unknown[]
  return [
    ...own.filter((v): v is string => typeof v === 'string').map(rule => ({ rule, file: 'your Claude Code settings.json' })),
    ...['.claude/settings.json', '.claude/settings.local.json'].flatMap(file => rules(`${cwd}/${file}`).map(rule => ({ rule, file }))),
  ]
}
