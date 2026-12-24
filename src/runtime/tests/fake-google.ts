import type { RawEvent, RawMessage } from '../../core/google.ts'

const b64 = (s: string) => Buffer.from(s).toString('base64url')

export function fakeMessage(id: string, o: { from?: string; subject?: string; body?: string; at?: number; labels?: string[]; headers?: Record<string, string> } = {}): RawMessage {
  const headers = { From: o.from ?? 'Ana <ana@example.test>', Subject: o.subject ?? 'Hello', Date: 'Tue, 14 Nov 2023 22:13:20 +0000', ...o.headers }
  return {
    id, snippet: (o.body ?? 'Hi').slice(0, 40), internalDate: String(o.at ?? 1_700_000_000_000), labelIds: o.labels ?? ['INBOX', 'UNREAD'],
    payload: { mimeType: 'text/plain', headers: Object.entries(headers).map(([name, value]) => ({ name, value })), body: { data: b64(o.body ?? 'Hi') } },
  }
}

export function fakeGoogle() {
  const state = { messages: [] as RawMessage[], events: [] as RawEvent[], revoked: false, refreshes: 0, calls: [] as string[], lastQuery: '' }
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    state.calls.push(`${init?.method ?? 'GET'} ${url.host}${url.pathname}`)
    if (url.host === 'oauth2.googleapis.com') {
      const form = new URLSearchParams(String(init?.body))
      if (state.revoked || form.get('refresh_token') === 'revoked') return json(400, { error: 'invalid_grant' })
      state.refreshes++
      return json(200, { access_token: `acc-${state.refreshes}`, expires_in: 3600 })
    }
    const auth = new Headers(init?.headers).get('authorization')
    if (auth !== `Bearer acc-${state.refreshes}`) return json(401, { error: { message: 'bad token' } })
    if (url.pathname.endsWith('/events')) return json(200, { items: state.events.slice(0, Number(url.searchParams.get('maxResults') ?? 10)) })
    if (url.pathname.endsWith('/messages')) {
      const q = url.searchParams.get('q') ?? ''
      state.lastQuery = q
      const after = Number(/after:(\d+)/.exec(q)?.[1] ?? 0)
      const words = q.replace(/\b(in|is|after):\S+/g, '').trim().toLowerCase()
      const hits = state.messages.filter(m => (!q.includes('is:unread') || m.labelIds?.includes('UNREAD')) && Number(m.internalDate) / 1000 >= after && (!words || JSON.stringify(m).toLowerCase().includes(words)))
      return json(200, { messages: hits.slice(0, Number(url.searchParams.get('maxResults') ?? 10)).map(m => ({ id: m.id })) })
    }
    const m = state.messages.find(x => url.pathname.endsWith(`/messages/${x.id}`))
    return m ? json(200, m) : json(404, { error: { message: 'not found' } })
  }) as typeof globalThis.fetch
  return { state, fetch }
}
