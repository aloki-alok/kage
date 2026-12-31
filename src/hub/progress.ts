import { log } from '../runtime/log.ts'

const EVERY_MS = 3 * 60_000
const DOING: Record<string, string> = { Read: 'reading files', Grep: 'searching files', Glob: 'searching files', Edit: 'changing files', Write: 'writing files', Bash: 'running a command', WebSearch: 'searching the web', mcp__kage__web_search: 'searching the web', WebFetch: 'reading a web page', Agent: 'waiting for a helper', Task: 'waiting for a helper' }

type Line = { channel: string; ts: string; text: string; from: number; shownAt: number; edited: boolean; doing: string }

function doingOf(tool: string): string {
  const server = /^mcp__(?:claude_ai_)?(.+?)__/.exec(tool)?.[1]
  return DOING[tool] ?? (server && server !== 'kage' ? `using ${server.replaceAll('_', ' ')}` : 'thinking')
}

export function progressLines(o: { on: () => boolean; now: () => number; edit: (channel: string, ts: string, text: string) => Promise<unknown>; background: (key: string) => boolean }) {
  const lines = new Map<string, Line>()
  const show = (l: Line, note: string) => o.edit(l.channel, l.ts, note ? `${l.text}\n_${note}_` : l.text).catch(e => log('could not update a progress line', (e as Error).message))
  return {
    acked(key: string, channel: string, ts: string, text: string) {
      if (o.on()) lines.set(key, { channel, ts, text, from: o.now(), shownAt: o.now(), edited: false, doing: 'thinking' })
    },
    changed(channel: string, ts: string) { for (const [key, l] of lines) if (l.channel === channel && l.ts === ts) lines.delete(key) },
    tool(key: string, tool: string) { const l = lines.get(key); if (l) l.doing = doingOf(tool) },
    async tick() {
      for (const l of lines.values()) {
        if (o.now() - l.shownAt < EVERY_MS) continue
        Object.assign(l, { shownAt: o.now(), edited: true })
        await show(l, `${Math.round((o.now() - l.from) / 60_000)} min in. Now: ${l.doing}.`)
      }
    },
    async ended(key: string) {
      const l = lines.get(key)
      lines.delete(key)
      if (l && o.background(key)) return void await show(l, 'Still going: a background task runs, and I post when it ends.')
      if (l?.edited) await show(l, '')
    },
  }
}
