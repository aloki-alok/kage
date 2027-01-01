
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
export const noChannelTag = (s: string) => s.replace(/<(\/?channel)/gi, '&lt;$1')
export const quoted = (s: string) => noChannelTag(s).split(/\r\n|\r|\n|\u2028|\u2029/).map(l => `> ${l}`).join('\n')
export const quotedLine = (s: string) => oneLine(noChannelTag(s))

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function clipWords(text: string, limit: number) {
  if (text.length <= limit) return text
  const last = characters.segment(text).containing(limit)!
  const kept = text.slice(0, last.index).trimEnd()
  if (kept.length < last.index || /\s/.test(text[limit]!)) return kept
  return kept.replace(/\s+\S+$/, '') || kept
}
