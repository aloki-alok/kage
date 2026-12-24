import { execFile } from 'node:child_process'
import { oauthApp } from '../runtime/oauth-apps.ts'
import { tailscaleBin, tailscaleState } from '../runtime/tailscale.ts'
import { wahaSeen } from '../connectors/whatsapp.ts'
import { readSettings } from '../runtime/config-files.ts'

const STALE_MS = 30_000

type Waha = { url: string; key: string } | undefined
type Seen = { reached: boolean; code?: number; status?: string }

const tunnelUp = () => { const bin = tailscaleBin(), ts = bin ? tailscaleState(bin) : undefined; return !!(ts?.running && ts.funnel && ts.dns) }
const ghLoggedIn = () => new Promise<boolean>(done => { execFile('gh', ['auth', 'status'], { timeout: 10_000 }, err => done(!err)) })

type Live = { chrome?: () => boolean | undefined; github?: () => number | undefined; voiceHeard?: () => boolean }

export function connectorFacts(o: { envFile: string; waha: Waha; now?: () => number } & Live) {
  const now = o.now ?? Date.now
  let checkedAt = -Infinity, refreshing = false
  let tunnel: boolean | undefined, gh = false, whatsapp: Seen | undefined

  async function refreshWhatsapp() {
    whatsapp = o.waha ? await wahaSeen(o.waha.url, o.waha.key, 3_000) : undefined
  }

  async function refresh() {
    refreshing = true
    try {
      tunnel = tunnelUp()
      gh = await ghLoggedIn()
      await refreshWhatsapp()
      checkedAt = now()
    } finally { refreshing = false }
  }

  const facts = () => {
    if (!refreshing && now() - checkedAt > STALE_MS) void refresh()
    const login = readSettings(o.envFile).config.connectors?.github?.login
    return {
      slackApp: oauthApp(o.envFile, 'slack') !== undefined,
      googleApp: oauthApp(o.envFile, 'google') !== undefined,
      githubReady: !!tunnel && (!!login || gh),
      whatsapp,
      tunnelUp: tunnel,
      chromeConnected: o.chrome?.(),
      githubInstalls: o.github?.(),
      voiceHeard: o.voiceHeard?.() ?? false,
    }
  }

  return Object.assign(facts, { refreshWhatsapp })
}
