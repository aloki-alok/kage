const MAX = 120
export const short = (s: string) => {
  const first = s.trim().split('\n')[0]!.trim()
  return first.length > MAX ? `${first.slice(0, MAX - 1)}…` : first
}
export const REPLY_TOOL = /^mcp__(plugin_kage_)?kage__reply$/
export const toolName = (name: string) => name.startsWith('mcp__') ? name.slice(name.lastIndexOf('__') + 2).replaceAll('_', ' ') : name

export function stepTime(raw: string): number | undefined {
  try {
    const t = Date.parse((JSON.parse(raw) as { timestamp?: string }).timestamp ?? '')
    return Number.isNaN(t) ? undefined : t
  } catch { return undefined }
}

export const stepTitle = (i: Record<string, unknown>) => String(i.description ?? i.command ?? i.file_path ?? i.pattern ?? i.prompt ?? i.url ?? '')

type Queued = { type?: string; commandMode?: string; isMeta?: boolean; origin?: { kind?: string }; prompt?: unknown }
export type SaidLine = { type?: string; isCompactSummary?: boolean; attachment?: Queued; message?: { content?: unknown } }
function sentMidTurn({ type, attachment: a }: SaidLine): string | undefined {
  const sent = type === 'attachment' && a?.type === 'queued_command' && a.commandMode === 'prompt' && !a.isMeta && (a.origin?.kind ?? 'human') === 'human'
  return sent && typeof a.prompt === 'string' ? a.prompt : undefined
}
export const userContent = (r: SaidLine): unknown => (r.isCompactSummary ? undefined : r.type === 'user' ? r.message?.content : sentMidTurn(r))

export type Step = { kind: string; text: string }

export function transcriptSteps(raw: string, hide: (s: string) => string = s => s): Step[] {
  const shown = (s: string) => short(hide(s))
  let r: SaidLine
  try { r = JSON.parse(raw) } catch { return [] }
  const content = r.message?.content, said = userContent(r)
  if (typeof said === 'string') {
    const m = /^<channel [^>]*>\n([^\n]*)/.exec(hide(said))
    return [{ kind: m ? 'task' : 'input', text: shown(m ? m[1]! : said) }]
  }
  if (!Array.isArray(content)) return []
  const out: Step[] = []
  for (const b of content as { type?: string; text?: string; name?: string; input?: Record<string, unknown>; is_error?: boolean; content?: unknown }[]) {
    if (r.type === 'assistant' && b.type === 'text' && b.text?.trim()) out.push({ kind: 'says', text: shown(b.text) })
    else if (r.type === 'assistant' && b.type === 'tool_use' && b.name) {
      const i = b.input ?? {}
      if (REPLY_TOOL.test(b.name)) out.push({ kind: 'reply', text: shown(String(i.text ?? '')) })
      else out.push({ kind: toolName(b.name), text: shown(stepTitle(i)) })
    } else if (r.type === 'user' && b.type === 'tool_result' && b.is_error) {
      const c = b.content
      out.push({ kind: 'error', text: shown(typeof c === 'string' ? c : Array.isArray(c) ? c.map(x => x?.text ?? '').join('') : '') })
    }
  }
  return out
}

export function transcriptLine(raw: string): string | undefined {
  const steps = transcriptSteps(raw)
  return steps.length ? steps.map(s => `${s.kind.padEnd(5)} ${s.text}`.trimEnd()).join('\n') : undefined
}

export function sentTexts(lines: string[]): string[] {
  const out: string[] = []
  for (const raw of lines) {
    let r: { type?: string; message?: { content?: unknown } }
    try { r = JSON.parse(raw) } catch { continue }
    if (r.type !== 'assistant' || !Array.isArray(r.message?.content)) continue
    for (const b of r.message!.content as { type?: string; name?: string; input?: { text?: unknown } }[]) {
      if (b.type === 'tool_use' && /^mcp__(plugin_kage_)?kage__(reply|post_as_kage)$/.test(b.name ?? '') && typeof b.input?.text === 'string') out.push(b.input.text)
    }
  }
  return out
}


export function repliesIn(raw: string): { text: string; asksOwner?: string }[] {
  let r: { type?: string; message?: { content?: unknown } }
  try { r = JSON.parse(raw) } catch { return [] }
  if (r.type !== 'assistant' || !Array.isArray(r.message?.content)) return []
  return (r.message.content as { type?: string; name?: string; input?: { text?: unknown; waiting?: unknown; waiting_on?: unknown } }[]).flatMap(b => {
    if (b.type !== 'tool_use' || !REPLY_TOOL.test(b.name ?? '') || typeof b.input?.text !== 'string') return []
    const ask = typeof b.input.waiting === 'string' && b.input.waiting.trim() && b.input.waiting_on === 'owner' ? b.input.waiting.trim() : undefined
    return [{ text: b.input.text, ...ask && { asksOwner: ask } }]
  })
}

export function userLineWith(raw: string, words: string): boolean {
  let r: SaidLine
  try { r = JSON.parse(raw) } catch { return false }
  const c = userContent(r)
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((b: { text?: unknown }) => typeof b?.text === 'string' ? b.text : '').join('\n') : ''
  return text.includes(words)
}
