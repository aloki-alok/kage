type Input = Record<string, unknown>

const diff = (old: unknown, now: unknown) => [
  ...String(old ?? '').split('\n').map(l => `- ${l}`),
  ...String(now ?? '').split('\n').map(l => `+ ${l}`),
].join('\n')

const field = ([k, v]: [string, unknown]) =>
  typeof v === 'string' ? `${k}: ${v.replaceAll('\n', '\n  ')}` : `${k}: ${JSON.stringify(v)}`

const text = (v: unknown) => typeof v === 'string' ? v.trim() : ''
export function cardTitle(tool: string, input: Input): string {
  const description = text(input.description)
  if (description) return description.split('\n')[0]!.trim()
  if (tool === 'Bash') return text(input.command).split('\n')[0]!.trim()
  return text(input.file_path) || text(input.pattern) || text(input.url) || text(input.prompt)
}

export function approvalPreview(tool: string, input: Input): string {
  if (tool === 'Bash') return String(input.command ?? '')
  if (tool === 'Edit') return `${input.file_path}\n${diff(input.old_string, input.new_string)}`
  if (tool === 'MultiEdit') {
    const edits = (input.edits ?? []) as Input[]
    return `${input.file_path}\n${edits.map(e => diff(e.old_string, e.new_string)).join('\n\n')}`
  }
  if (tool === 'Write') return `${input.file_path}\n${input.content ?? ''}`
  return Object.entries(input).map(field).join('\n')
}
