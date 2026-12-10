import { claudeGoogleOf, factsOf, type ClaudeGoogle } from '../core/claude-google.ts'
import { liveTools } from '../core/job-needs.ts'
import type { Saved } from '../runtime/store.ts'

const KEY = 'claude-google'
const EVERY_MS = 3 * 60_000
type Servers = Parameters<typeof liveTools>[0]
const EMPTY: ClaudeGoogle = { gmail: [], calendar: [] }

const strings = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

export function claudeConnectors(o: { saved: Saved; look?: () => Promise<Servers> }) {
  const stored = o.saved.load(KEY) as Partial<ClaudeGoogle> | undefined
  let known: ClaudeGoogle = stored ? { gmail: strings(stored.gmail), calendar: strings(stored.calendar) } : EMPTY
  const seen = async (servers: Servers) => {
    const live = liveTools(servers)
    if (live.pending.some(p => /^mcp__claude_ai_(Gmail|Google_Calendar)__$/.test(p))) return
    known = claudeGoogleOf(live.tools)
    o.saved.save(KEY, known)
  }
  const look = o.look
  return {
    seen,
    facts: () => factsOf(known),
    tools: () => known.gmail,
    job: look && { name: 'claude connectors', every: EVERY_MS, run: async (_now: number) => seen(await look()) },
  }
}
