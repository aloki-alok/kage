#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { ENV_FILE, settings } from './home.ts'
import { updateConfig } from '../runtime/config-files.ts'
import { appReady, appStopped, tunnelLines, tunnelPlan, tunnelRecord, tunnelRoutes } from '../core/tunnel.ts'
import { render, type Line } from '../core/doctor.ts'
import { appLines, APP_REPORT_ENV } from '../core/app-report.ts'
import { tailscaleBin, tailscaleRun, tailscaleState } from '../runtime/tailscale.ts'

const inApp = !!process.env[APP_REPORT_ENV]
const die = (msg: string, line?: Line): never => {
  if (inApp && line) console.log(appLines([line]))
  else console.error(msg)
  process.exit(1)
}
const arg = process.argv[2] || 'on'
if (arg !== 'on' && arg !== 'off') die('Usage: kage tunnel [on|off]')
const to = arg as 'on' | 'off'
const missing = 'Tailscale is not installed. Get it at https://tailscale.com/download, sign in, then run kage tunnel on again.'
const bin = tailscaleBin() ?? die(missing, appStopped.missing(missing))
const before = tailscaleState(bin)
const down = 'Tailscale is not running. Run tailscale up, then kage tunnel on again.'
if (!before.running) die(down, appStopped.signedOut(down, process.platform))
const unread = (did: string) => `Kage could not read what Tailscale serves (tailscale serve status --json failed), so it ${did}. Run kage tunnel ${to} again.`
if (before.serve === undefined) die(unread('changed nothing'), appStopped.unread(unread('changed nothing')))
const said = (e: unknown) => ['stdout', 'stderr'].map(k => String((e as Record<string, unknown>)[k] ?? '')).join('\n').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('Warning:'))
const funnelLink = () => {
  const check = ['--https=8443', '--set-path=/kage-funnel-check']
  try {
    execFileSync(bin, ['funnel', '--bg', '--yes', ...check, 'http://127.0.0.1:9'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 8_000 })
    return undefined
  } catch (e) { return said(e).find(l => l.startsWith('https://')) } finally {
    try { tailscaleRun(bin, ['funnel', ...check, 'off']) } catch { }
  }
}

const s = settings()
const plan = tunnelPlan(s, { funnel: before.funnel, status: before.serve }, to)
const save = (targets: string[]) => updateConfig(ENV_FILE, c => ({ ...c, tunnel: { provider: to === 'on' ? 'tailscale' : 'off', ...targets.length && { targets } } }))
save(tunnelRecord(s, undefined, plan.opens))
const failed: Line[] = []
const fail = (text: string, say: string) => failed.push({ kind: 'fail', text, app: { say, fix: { run: 'tunnel' } } })
for (const args of plan.run) {
  try { tailscaleRun(bin, args) } catch (e) { fail(`tailscale ${args.join(' ')}: ${said(e).join(' ') || (e as Error).message}`, 'Tailscale refused to open or close an address.') }
}
if (plan.foreign.length) fail(`Port 8443 holds ${plan.foreign.join(', ')}, which Kage did not make. Funnel would make it public too, so Kage's public routes stay closed. Move it to another port, then run kage tunnel on again.`, 'Something Kage did not make uses port 8443 in Tailscale, so Kage opened nothing. Move it to another port.')
const blocked = to === 'on' && !plan.foreign.length && (plan.waitsForFunnel || inApp && !before.funnel)
const link = blocked ? funnelLink() : undefined
if (blocked && !inApp) failed.push({ kind: 'fail', text: `Funnel is not allowed for this machine, so the public routes stay closed. Allow it${link ? ` at ${link}` : ' in the Tailscale admin page'}, then run kage tunnel on again.` })
const now = tailscaleState(bin), wanted = to === 'on' ? tunnelRoutes(s) : [], targets = tunnelRecord(s, now.serve, plan.opens)
save(targets)
if (now.serve === undefined) fail(unread('kept every route it may have opened in its record'), 'Kage could not read what Tailscale is sharing after the change.')
const made = { ...s, config: { ...s.config, tunnel: { targets } } }
const left = to === 'off' && now.serve !== undefined ? tunnelPlan(made, { funnel: false, status: now.serve }, 'off').run : []
for (const args of left) fail(`Kage could not close a route. Run tailscale ${args.join(' ')}.`, 'Kage could not close one public address.')

const states = now.serve === undefined ? [] : tunnelLines({ provider: 'tailscale', installed: true, ...now, routes: wanted, status: now.serve })
if (inApp) {
  const lines = blocked ? [appStopped.blocked(link)] : [...states, ...failed]
  console.log(appLines(lines.some(l => l.kind === 'fail') ? lines : [...lines, appReady(wanted.length)]))
} else {
  for (const line of states) console.log(render(line))
  if (to === 'off' && now.serve !== undefined && !left.length) console.log('Every Kage route is closed.')
  else if (to === 'on' && !wanted.length) console.log('No connector that is on needs a route. Run kage tunnel on again after you turn one on.')
  for (const f of failed) console.error(f.text)
}
process.exit(failed.length || blocked && inApp ? 1 : 0)
