import { wahaSeen } from '../connectors/whatsapp.ts'

type Linked = { status: string; qr?: string } | { refused: string }

export function whatsappLink(o: { url: string; key: string }): () => Promise<Linked> {
  const call = (path: string, init: RequestInit = {}) => fetch(o.url + path, { ...init, headers: { 'X-Api-Key': o.key, 'Content-Type': 'application/json', ...init.headers }, signal: AbortSignal.timeout(10_000) })
  const start = async (path: string, body?: object) => { await call(path, { method: 'POST', ...body && { body: JSON.stringify(body) } }) }

  return async () => {
    const seen = await wahaSeen(o.url, o.key)
    if (!seen.reached) return { refused: 'The WhatsApp bridge is not running on this Mac.' }
    if (seen.code !== 200 && seen.code !== 404) return { refused: 'The WhatsApp bridge did not accept Kage. Check it from the terminal with kage doctor.' }
    if (seen.code === 404) { await start('/api/sessions', { name: 'default', start: true }); return { status: 'STARTING' } }
    if (seen.status === 'WORKING') return { status: 'WORKING' }
    if (seen.status === 'STOPPED') { await start('/api/sessions/default/start'); return { status: 'STARTING' } }
    if (seen.status === 'FAILED') { await start('/api/sessions/default/restart'); return { status: 'STARTING' } }
    if (seen.status !== 'SCAN_QR_CODE') return { status: seen.status ?? 'STARTING' }
    const qr = await call('/api/default/auth/qr?format=image', { headers: { Accept: 'image/png' } })
    if (!qr.ok) return { status: 'STARTING' }
    return { status: 'SCAN_QR_CODE', qr: `data:image/png;base64,${Buffer.from(await qr.arrayBuffer()).toString('base64')}` }
  }
}
