
export const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
export const noChannelTag = (s: string) => s.replace(/<(\/?channel)/gi, '&lt;$1')
export const quoted = (s: string) => noChannelTag(s).split(/\r\n|\r|\n|\u2028|\u2029/).map(l => `> ${l}`).join('\n')
export const quotedLine = (s: string) => oneLine(noChannelTag(s))
