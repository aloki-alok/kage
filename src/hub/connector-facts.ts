import { oauthApp } from '../runtime/oauth-apps.ts'
import { wahaSeen } from '../connectors/whatsapp.ts'

const STALE_MS = 30_000

type Waha = { url: string; key: string } | undefined
type Seen = { reached: boolean; code?: number; status?: string }

export function connectorFacts(o: { envFile: string; waha: Waha; now?: () => number }) {
  const now = o.now ?? Date.now
  let checkedAt = -Infinity, refreshing = false
  let whatsapp: Seen | undefined

  async function refreshWhatsapp() {
    whatsapp = o.waha ? await wahaSeen(o.waha.url, o.waha.key, 3_000) : undefined
  }

  async function refresh() {
    refreshing = true
    try {
      await refreshWhatsapp()
      checkedAt = now()
    } finally { refreshing = false }
  }

  const facts = () => {
    if (!refreshing && now() - checkedAt > STALE_MS) void refresh()
    return {
      slackApp: oauthApp(o.envFile, 'slack') !== undefined,
      googleApp: oauthApp(o.envFile, 'google') !== undefined,
      whatsapp,
    }
  }

  return Object.assign(facts, { refreshWhatsapp })
}
