export type OpenTarget = { app?: string; url?: string }

const APP = /^[\p{L}\p{N}][\p{L}\p{N} .&+']{0,59}$/u
const SITE_NAME = /^[a-z0-9]{3,}$/

function theySaid(name: string, words: readonly string[]): boolean {
  return words.some((_, from) => words.slice(from).some((_, more) => words.slice(from, from + more + 1).join('') === name))
}

function siteTheySaid(text: string, heard: string): string | undefined {
  let u: URL
  try { u = new URL(text) } catch { return undefined }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined
  if (u.username || u.password || u.port || u.pathname !== '/' || u.search || u.hash) return undefined
  const words = heard.toLowerCase().match(/[a-z0-9]+/g) ?? [], names = u.hostname.split('.'), ending = names.pop()!
  if (!names.length || !/^[a-z]+$/.test(ending) || (ending !== 'com' && !theySaid(ending, words))) return undefined
  return names.at(-1) !== 'www' && names.every(n => n === 'www' || (SITE_NAME.test(n) && theySaid(n, words))) ? u.href : undefined
}

export function openTarget(text: string, heard: string): OpenTarget | undefined {
  const words = text.trim().split(/\s+/), last = words.at(-1)!
  const url = last.includes(':') ? siteTheySaid(last, heard) : undefined
  if (last.includes(':') && !url) return undefined
  const app = (url ? words.slice(0, -1) : words).join(' ')
  if (app && !APP.test(app)) return undefined
  return app || url ? { ...app && { app }, ...url && { url } } : undefined
}
