import { oauthApp } from '../runtime/oauth-apps.ts'
import { tailscaleBin, tailscaleState } from '../runtime/tailscale.ts'
import { wahaSeen } from '../connectors/whatsapp.ts'

const STALE_MS = 30_000

type Waha = { url: string; key: string } | undefined
type Seen = { reached: boolean; code?: number; status?: string }

const tunnelUp = () => { const bin = tailscaleBin(), ts = bin ? tailscaleState(bin) : undefined; return !!(ts?.running && ts.funnel && ts.dns) }

type Live = { tunnelUp?: () => boolean; chrome?: () => boolean | undefined; github?: () => number | undefined; voiceHeard?: () => boolean }

export function connectorFacts(o: { envFile: string; waha: Waha; now?: () => number } & Live) {
  const now = o.now ?? Date.now
  let checkedAt = -Infinity, refreshing = false
  let tunnel: boolean | undefined, whatsapp: Seen | undefined

  async function refreshWhatsapp() {
    whatsapp = o.waha ? await wahaSeen(o.waha.url, o.waha.key, 3_000) : undefined
  }

  async function refresh() {
    refreshing = true
    try {
      tunnel = (o.tunnelUp ?? tunnelUp)()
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
      tunnelUp: tunnel,
      chromeConnected: o.chrome?.(),
      githubInstalls: o.github?.(),
      voiceHeard: o.voiceHeard?.() ?? false,
    }
  }

  return Object.assign(facts, { refreshWhatsapp })
}
