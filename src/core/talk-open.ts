export type OpenTarget = { app?: string; url?: string }

const APP = /^[\p{L}\p{N}][\p{L}\p{N} .&+']{0,59}$/u
const ADDRESS_MOST = 120

function webAddress(text: string): string | undefined {
  try {
    const u = new URL(text)
    return (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !u.search && !u.hash && u.href.length <= ADDRESS_MOST ? u.href : undefined
  } catch { return undefined }
}

export function openTarget(text: string): OpenTarget | undefined {
  const words = text.trim().split(/\s+/), last = words.at(-1)!
  const url = last.includes(':') ? webAddress(last) : undefined
  if (last.includes(':') && !url) return undefined
  const app = (url ? words.slice(0, -1) : words).join(' ')
  if (app && !APP.test(app)) return undefined
  return app || url ? { ...app && { app }, ...url && { url } } : undefined
}
