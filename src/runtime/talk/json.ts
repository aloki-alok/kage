export const field = (v: unknown, name: string) => v && typeof v === 'object' ? (v as Record<string, unknown>)[name] : undefined

export function parsed(line: string): unknown {
  try { return JSON.parse(line) } catch { return undefined }
}
