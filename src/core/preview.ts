type Input = Record<string, unknown>

const diff = (old: unknown, now: unknown) => [
  ...String(old ?? '').split('\n').map(l => `- ${l}`),
  ...String(now ?? '').split('\n').map(l => `+ ${l}`),
].join('\n')

const edit = (e: Input) => `${e.replace_all === true ? 'Every match in the file:\n' : ''}${diff(e.old_string, e.new_string)}`

const field = ([k, v]: [string, unknown]) =>
  typeof v === 'string' ? `${k}: ${v.replaceAll('\n', '\n  ')}` : `${k}: ${JSON.stringify(v)}`
const plain = (v: unknown): v is Input => !!v && typeof v === 'object' && !Array.isArray(v)

export function cardTitle(tool: string, input: Input, hide: (s: string) => string = s => s): string {
  const text = (v: unknown) => typeof v === 'string' ? hide(v).trim() : ''
  const description = text(input.description)
  if (description) return description.split('\n')[0]!.trim()
  if (tool === 'Bash') return text(input.command).split('\n')[0]!.trim()
  return text(input.file_path) || text(input.pattern) || text(input.url) || text(input.prompt)
}

export function approvalPreview(tool: string, input: Input): string {
  if (tool === 'Bash') return String(input.command ?? '')
  if (tool === 'Edit') return `${input.file_path}\n${edit(input)}`
  if (tool === 'MultiEdit') {
    const edits = (input.edits ?? []) as Input[]
    return `${input.file_path}\n${edits.map(edit).join('\n\n')}`
  }
  if (tool === 'Write') return `${input.file_path}\n${input.content ?? ''}`
  if ((tool === 'schedule' || tool === 'mcp__kage__schedule') && plain(input.probe)) {
    const { command, ...probeRest } = input.probe, { probe: _, ...rest } = input
    return [field(['command', command ?? '']), ...Object.entries(probeRest).map(field), ...Object.entries(rest).map(field)].join('\n')
  }
  return Object.entries(input).map(field).join('\n')
}
