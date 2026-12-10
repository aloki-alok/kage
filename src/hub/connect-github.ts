import { execFileSync, spawn } from 'node:child_process'
import { connectorStates } from '../core/connect.ts'
import { createApp as createGithubApp } from '../runtime/github-app.ts'
import { tailscaleBin, tailscaleState } from '../runtime/tailscale.ts'
import { readSettings, updateConfig, updateSecrets } from '../runtime/config-files.ts'
import { log } from '../runtime/log.ts'

type Setup = { url: string } | { unsupported: string } | { refused: string }
type Deps = {
  envFile: string
  tunnelHost: () => string | undefined
  login: () => { login: string; id?: number } | undefined
  createApp: typeof createGithubApp
  routeOn: () => void
}

const NEEDS_ADDRESS = 'GitHub needs a public address for the app, so it can send Kage the tags. 1. In a terminal, run kage tunnel on and allow Funnel when it asks. 2. Press Connect GitHub again.'
const NEEDS_LOGIN = 'Kage needs your GitHub account name. 1. In a terminal, run gh auth login, or run kage config set connectors.github.login <your GitHub name>. 2. Press Connect GitHub again.'

export function githubSetup(d: Deps) {
  let open: Promise<Setup> | undefined

  async function begin(host: string, who: { login: string; id?: number }): Promise<Setup> {
    let opened!: (url: string) => void
    const page = new Promise<string>(r => { opened = r })
    const app = d.createApp({ login: who.login, hook: `https://${host}:8443/github`, open: opened })
    void app.then(made => {
      updateSecrets(d.envFile, s => ({ ...s, githubAppKey: made.key, githubSecret: made.secret }))
      updateConfig(d.envFile, c => {
        const gh = c.connectors?.github ?? {}
        return { ...c, connectors: { ...c.connectors, github: { ...gh, login: who.login, userId: gh.userId ?? who.id ?? made.ownerId, app: { id: made.id, slug: made.slug }, accounts: [...new Set([who.login, ...gh.accounts ?? []])] } } }
      })
      d.routeOn()
    }).catch(e => log('github setup did not finish:', e instanceof Error ? e.message : 'unknown error')).finally(() => { open = undefined })
    return { url: await Promise.race([page, app.then(() => '', () => '')]) }
  }

  async function start(): Promise<Setup> {
    const settings = readSettings(d.envFile)
    if (connectorStates(settings).github.state === 'on') return { refused: 'GitHub is already connected. Disconnect it first.' }
    if (open) return open
    const host = d.tunnelHost()
    if (!host) return { unsupported: NEEDS_ADDRESS }
    const who = settings.config.connectors?.github?.login ? { login: settings.config.connectors.github.login, id: settings.config.connectors.github.userId } : d.login()
    if (!who) return { unsupported: NEEDS_LOGIN }
    open = begin(host, who)
    const r = await open
    if ('url' in r && !r.url) { open = undefined; return { refused: 'GitHub setup could not start. Try again.' } }
    return r
  }
  return { start }
}

const ghUser = (): { login: string; id: number } | undefined => {
  try { return JSON.parse(execFileSync('gh', ['api', 'user', '--jq', '{login, id}'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 })) } catch { return undefined }
}

export function liveGithubSetup(o: { envFile: string; code: string }) {
  return githubSetup({
    envFile: o.envFile, createApp: createGithubApp, login: ghUser,
    tunnelHost: () => { const bin = tailscaleBin(), ts = bin ? tailscaleState(bin) : undefined; return ts?.running && ts.funnel ? ts.dns?.replace(/\.$/, '') : undefined },
    routeOn: () => { spawn(process.execPath, [`${o.code}/src/cli/tunnel.ts`, 'on'], { stdio: 'ignore', env: process.env, detached: true }).unref() },
  })
}
