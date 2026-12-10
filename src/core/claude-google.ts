export type ClaudeGoogle = { gmail: string[]; calendar: string[] }
export type ClaudeFacts = { gmail: boolean; calendar: boolean }

export const CLAUDE_CONNECTORS_URL = 'https://claude.ai/settings/connectors'
export const CONNECT_IN_CLAUDE = 'Connect Gmail and Google Calendar in Claude, then come back'
export const OWN_GOOGLE_APP = 'Use my own Google app'

const READ = /^(search|get|read|list|fetch)_/
const WRITE = /draft|label|send|create|delete|modify|trash|update|archive|authenticat/
const GMAIL = /^mcp__claude_ai_Gmail__(.+)$/
const CALENDAR = /^mcp__claude_ai_Google_Calendar__(.+)$/

export function claudeGoogleOf(tools: Iterable<string>): ClaudeGoogle {
  const out: ClaudeGoogle = { gmail: [], calendar: [] }
  for (const t of tools) {
    const g = GMAIL.exec(t)?.[1], c = CALENDAR.exec(t)?.[1]
    if (g && READ.test(g) && !WRITE.test(g)) out.gmail.push(t)
    else if (c && READ.test(c) && !WRITE.test(c)) out.calendar.push(t)
  }
  return out
}

export const factsOf = (g: ClaudeGoogle): ClaudeFacts => ({ gmail: g.gmail.length > 0, calendar: g.calendar.length > 0 })
