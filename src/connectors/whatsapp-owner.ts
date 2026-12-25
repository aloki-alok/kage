import { phoneOfJid } from '../core/owner-profile.ts'
import { ownerNote, waOutgoing } from '../core/whatsapp.ts'
import { log } from '../runtime/log.ts'

export const API_MS = 5_000
export const SEND_MS = 60_000

export async function wahaSelf(url: string, key: string): Promise<string | undefined> {
  try {
    const r = await fetch(`${url}/api/sessions/default/me`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(5_000) })
    return ((await r.json()) as { id?: string } | null)?.id
  } catch { return undefined }
}

export function wahaToOwner(url: string, key: string, title: string, name: string): (text: string) => Promise<boolean> {
  const call = (path: string, init?: RequestInit) => fetch(url + path, { signal: AbortSignal.timeout(API_MS), ...init, headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' } })
  return async text => {
    const note = ownerNote(text, name)
    if (!note) return false
    try {
      const me = ((await (await call('/api/sessions/default/me')).json()) as { id?: string } | null)?.id
      if (!me) return false
      const { ok } = await call('/api/sendText', { method: 'POST', signal: AbortSignal.timeout(SEND_MS), body: JSON.stringify({ session: 'default', chatId: me, text: waOutgoing(note, title) }) })
      if (ok) log('whatsapp owner note sent')
      return ok
    } catch (e) { log('whatsapp owner note failed', e); return false }
  }
}

export async function wahaOwnerPhone(url: string, key: string): Promise<string | undefined> {
  try {
    const r = await fetch(`${url}/api/sessions/default/me`, { headers: { 'X-Api-Key': key }, signal: AbortSignal.timeout(5_000) })
    return phoneOfJid(((await r.json()) as { id?: string } | null)?.id)
  } catch (e) { log('whatsapp own number not read', e); return undefined }
}
