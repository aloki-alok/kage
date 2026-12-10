import { tunnelLines, tunnelPlan, tunnelRoutes } from '../../core/tunnel.ts'
import { settings } from '../home.ts'
import { tailscaleBin, tailscaleState } from '../../runtime/tailscale.ts'
import type { Group } from './context.ts'

export const tunnel: Group = async () => {
  const s = settings()
  const provider = s.config.tunnel?.provider, routes = tunnelRoutes(s)
  if (provider !== 'tailscale' || !routes.length) return []
  const bin = tailscaleBin()
  const now = bin ? tailscaleState(bin) : { running: false, funnel: false, serve: {} }
  const foreign = tunnelPlan(s, { funnel: now.funnel, status: now.serve }, 'on').foreign
  return tunnelLines({ provider, installed: !!bin, ...now, routes, status: now.serve, foreign })
}
