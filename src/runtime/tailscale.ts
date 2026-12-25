import { execFile, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import type { Config } from '../core/config.ts'
import { publicUrl } from '../core/tunnel.ts'

const MAC_APP = '/Applications/Tailscale.app/Contents/MacOS/Tailscale'

export function tailscaleBin(): string | undefined {
  try { execFileSync('tailscale', ['version'], { stdio: 'ignore', timeout: 10_000 }); return 'tailscale' } catch { return existsSync(MAC_APP) ? MAC_APP : undefined }
}

export const tailscaleRun = (bin: string, args: string[], withinMs = 30_000) =>
  execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: withinMs, killSignal: 'SIGKILL' })

export const tailscaleAsk = (bin: string, args: string[], withinMs = 30_000, signal?: AbortSignal) => new Promise<string>((done, fail) => {
  execFile(bin, args, { encoding: 'utf8', timeout: withinMs, killSignal: 'SIGKILL', signal }, (e, stdout, stderr) => e ? fail(Object.assign(e, { stdout, stderr })) : done(stdout))
})

export function tailscaleState(bin: string): { running: boolean; funnel: boolean; dns?: string; serve: unknown } {
  const json = (args: string[]): unknown => { try { return JSON.parse(tailscaleRun(bin, args) || '{}') } catch { return undefined } }
  const status = (json(['status', '--json']) ?? {}) as { BackendState?: string; Self?: { DNSName?: string; CapMap?: Record<string, unknown> } }
  return { running: status.BackendState === 'Running', funnel: 'funnel' in (status.Self?.CapMap ?? {}), dns: status.Self?.DNSName, serve: json(['serve', 'status', '--json']) }
}

export async function publicAddressUp(): Promise<boolean> {
  const bin = await findTailscale()
  if (!bin) return false
  try {
    const { BackendState, Self } = JSON.parse(await tailscaleAsk(bin, ['status', '--json']) || '{}') as { BackendState?: string; Self?: { DNSName?: string; CapMap?: Record<string, unknown> } }
    return BackendState === 'Running' && 'funnel' in (Self?.CapMap ?? {}) && !!Self?.DNSName
  } catch { return false }
}

export function tunnelUrl(config: Config, path: string) {
  if (config.tunnel?.provider === 'off') return undefined
  const bin = tailscaleBin(), ts = bin ? tailscaleState(bin) : undefined
  return ts?.running && ts.funnel ? publicUrl(ts.dns, path) : undefined
}

export const findTailscale = () => new Promise<string | undefined>(done => {
  execFile('tailscale', ['version'], { timeout: 10_000, killSignal: 'SIGKILL' }, e => done(!e ? 'tailscale' : existsSync(MAC_APP) ? MAC_APP : undefined))
})
