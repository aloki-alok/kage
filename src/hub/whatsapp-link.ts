import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { BridgeSeen } from '../core/whatsapp.ts'
import { wahaSeen } from '../connectors/whatsapp.ts'

type Linked = { status: string; qr?: string } | { refused: string }

const WONT_START = 'WhatsApp did not start. Kage keeps trying.'
const STAYED_FAILED = 'WhatsApp could not start. Press Try again.'

export function whatsappLink(o: { url: string; key: string; onWorking?: () => void }): (opening?: boolean) => Promise<Linked> {
  const call = (path: string, init: RequestInit = {}) => fetch(o.url + path, { ...init, headers: { 'X-Api-Key': o.key, 'Content-Type': 'application/json', ...init.headers }, signal: AbortSignal.timeout(10_000) })
  const start = async (path: string, body?: object) => {
    try { return (await call(path, { method: 'POST', ...body && { body: JSON.stringify(body) } })).ok } catch { return false }
  }
  const starting = async (path: string, body?: object): Promise<Linked> => (await start(path, body) ? { status: 'STARTING' } : { refused: WONT_START })

  return async (opening = false) => {
    const seen = await wahaSeen(o.url, o.key)
    if (!seen.reached) return { refused: 'The WhatsApp bridge is not running on this Mac.' }
    if (seen.code !== 200 && seen.code !== 404) return { refused: 'The WhatsApp bridge did not accept Kage. In Docker, restart the WhatsApp bridge, then press Try again.' }
    if (seen.code === 404) return starting('/api/sessions', { name: 'default', start: true })
    if (seen.status === 'WORKING') { o.onWorking?.(); return { status: 'WORKING' } }
    if (seen.status === 'STOPPED') return starting('/api/sessions/default/start')
    if (seen.status === 'FAILED') return opening ? starting('/api/sessions/default/restart') : { refused: STAYED_FAILED }
    if (seen.status !== 'SCAN_QR_CODE') return { status: seen.status ?? 'STARTING' }
    const qr = await call('/api/default/auth/qr?format=image', { headers: { Accept: 'image/png' } })
    if (!qr.ok) return { status: 'STARTING' }
    return { status: 'SCAN_QR_CODE', qr: `data:image/png;base64,${Buffer.from(await qr.arrayBuffer()).toString('base64')}` }
  }
}

export const repairBridge = (code: string, link: (opening?: boolean) => Promise<Linked>) => async (seen: BridgeSeen) => {
  if (!seen.reached) await promisify(execFile)(`${code}/waha/up.sh`, { timeout: 120_000 })
  else await link(true)
}
