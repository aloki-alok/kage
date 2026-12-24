#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, openSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { APP_PORT } from '../core/app-contract.ts'
import { appWindowCommand, CHROME_MAC } from '../core/app-window.ts'
import { appRunner } from '../runtime/app-run.ts'
import { appBridge } from '../runtime/app-bridge.ts'
import { codeOf, ensureAppBuilt, portHolder, type PortHolder } from '../runtime/app-build.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { appToken, readOwnerKey } from '../runtime/owner-key.ts'
import { DIR, HUB_LOG, SOCK, notRunning, settings } from './home.ts'

const mode = process.argv[2] || 'open'
const die = (msg: string, inMacApp = msg): never => { console.error(mode === 'url' ? inMacApp : msg); process.exit(1) }
if (!['open', 'url', 'stop', 'serve'].includes(mode)) die('Usage: kage app [stop]')

const HERE = fileURLToPath(import.meta.url)
const ROOT = dirname(dirname(dirname(HERE)))
const APP = join(ROOT, 'app')
const DIST = join(APP, 'dist')
const LOG = join(DIR, 'app.log')
const PORT = settings().config.app?.port ?? APP_PORT
const BASE = `http://127.0.0.1:${PORT}`
const KEY = readOwnerKey(DIR) || die('Kage could not read its owner key. Run kage app in your own terminal, not from a Kage session.', 'Kage could not read its key, the file owner.key in your Kage settings folder. Delete that file, then restart this computer.')
const FROM_OWNER = { authorization: `Bearer ${appToken(KEY)}` }
const PORT_TAKEN = `Another program holds port ${PORT}. Run kage config set app.port <a free port>, then kage app again.`
const PORT_TAKEN_IN_APP = `Another program uses port ${PORT}, which Kage needs. Quit that program, then press Try again.`
const portTaken = () => die(PORT_TAKEN, PORT_TAKEN_IN_APP)

const refused = (e: unknown) => (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED'

type Reached = Response | 'nobody' | 'mute'

async function reach(method: 'GET' | 'POST', path: string, headers: Record<string, string> = {}): Promise<Reached> {
  try { return await fetch(BASE + path, { method, headers, signal: AbortSignal.timeout(3_000) }) } catch (e) {
    return refused(e) ? 'nobody' : 'mute'
  }
}

const ownEnv = (...keys: string[]) => Object.fromEntries(keys.flatMap(k => (process.env[k] ? [[k, process.env[k]]] : [])))

const said = (r: Reached) => (typeof r === 'string' ? 'nothing' : String(r.status))

async function whoHoldsPort(): Promise<PortHolder> {
  const ping = await reach('GET', '/api/ping')
  if (ping === 'nobody') return 'nobody'
  if (ping === 'mute') return 'other'
  return portHolder(await ping.text(), codeOf(HERE))
}

async function endOldBridge() {
  await reach('POST', '/stop', FROM_OWNER)
  for (let tries = 0; tries < 30 && await whoHoldsPort() !== 'nobody'; tries++) await sleep(100)
  return whoHoldsPort()
}

async function startBridge() {
  const log = openSync(LOG, 'a', 0o600)
  spawn(process.execPath, [...process.execArgv, HERE, 'serve'], { detached: true, stdio: ['ignore', log, log], env: ownEnv('PATH', 'HOME', 'KAGE_ENV', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'CLAUDE_CONFIG_DIR') }).unref()
  for (let tries = 0; tries < 30; tries++) {
    await sleep(100)
    if ((await whoHoldsPort()) === 'bridge') return
  }
  die(`The app did not start. Its log is ${LOG}.`, 'Kage did not start. Press Try again.')
}

const hubAnswers = () => askSocket(SOCK, { type: 'board' }, 2_000).then(() => true, () => false)

async function startHub() {
  if (await hubAnswers()) return
  const service = join(ROOT, 'service.sh')
  const env = { ...ownEnv('HOME', 'KAGE_ENV', 'XDG_CONFIG_HOME'), PATH: `${dirname(process.execPath)}:${process.env.PATH ?? '/usr/bin:/bin'}` }
  if (spawnSync(service, ['installed'], { env, stdio: 'ignore' }).status !== 0) {
    if (mode === 'url') die('', 'Kage is not set up to run on this computer yet.')
    notRunning()
  }
  spawnSync(service, ['start'], { env, stdio: 'ignore', timeout: 15_000 })
  for (const until = Date.now() + 30_000; Date.now() < until; await sleep(200)) {
    if (await hubAnswers()) return
  }
  die(`Kage did not start. Its log is ${HUB_LOG}.`, 'Kage did not start. Press Try again.')
}

function buildStep(args: string[]) {
  if (args[0] === 'ci') console.error('Building the app page for this version of Kage.')
  return spawnSync('npm', args, { cwd: APP, stdio: ['ignore', 2, 2] }).status === 0
}

async function signedInUrl() {
  await startHub()
  const built = ensureAppBuilt(APP, buildStep)
  if ('failed' in built) die(`I could not build the app page: ${built.failed}. Its output is above.`, 'Kage could not build its screen. Install the newest Kage app.')
  if (!existsSync(join(DIST, 'index.html'))) die('The app page is missing from this install. Run the install line again, then kage app.', 'This copy of Kage is missing its screen. Install the newest Kage app.')
  const found = await whoHoldsPort(), holder = found === 'old bridge' ? await endOldBridge() : found
  if (holder === 'other') portTaken()
  if (holder === 'nobody') await startBridge()
  const minted = await reach('POST', '/mint', FROM_OWNER)
  if (typeof minted !== 'string' && minted.status === 401) die(`The app on port ${PORT} was started with an older owner key. End it (lsof -ti :${PORT} gives its process id), then run kage app again.`, 'An older copy of Kage is still running. Restart this computer, then open Kage.')
  if (typeof minted === 'string' || !minted.ok) return die(`The app answered ${said(minted)}. Its log is ${LOG}.`, 'Kage did not answer as expected. Press Try again.')
  return ((await minted.json()) as { url: string }).url
}

async function open() {
  const url = await signedInUrl()
  const [command, ...args] = appWindowCommand(url, process.platform, existsSync)
  if (command === CHROME_MAC) {
    const chrome = spawn(command, args, { detached: true, stdio: 'ignore' })
    chrome.once('error', () => spawnSync('open', [url], { stdio: 'ignore', timeout: 5_000 }))
    chrome.unref()
  }
  if (command === CHROME_MAC || spawnSync(command!, args, { stdio: 'ignore', timeout: 5_000 }).status === 0) console.log('Opened Kage.')
  else console.log(`Open this link in your browser within a minute: ${url}`)
}

async function stop() {
  const holder = await whoHoldsPort()
  if (holder === 'nobody') return console.log('The app is not open.')
  if (holder === 'other') portTaken()
  const stopped = await reach('POST', '/stop', FROM_OWNER)
  if (typeof stopped === 'string' || !stopped.ok) die(`The app did not stop (it answered ${said(stopped)}). End it with lsof -ti :${PORT}, then kill.`)
  console.log('Closed the app.')
}

function talkSettings() {
  const { config, secrets } = settings()
  return { talk: config.talk ?? {}, name: config.name ?? 'kage', ...typeof secrets.claudeToken === 'string' && { claudeToken: secrets.claudeToken } }
}

function serve() {
  const bridge = appBridge({ port: PORT, sock: SOCK, ownerKey: KEY, dist: DIST, code: codeOf(HERE), files: join(DIR, 'files'), onStop: quit, run: appRunner({ command: join(ROOT, 'setup.sh'), env: { ...ownEnv('HOME', 'KAGE_ENV', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME', 'CLAUDE_CONFIG_DIR'), PATH: `${dirname(process.execPath)}:${process.env.PATH ?? '/usr/bin:/bin'}:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin` } }), talk: { room: join(DIR, 'talk'), settings: talkSettings } })
  process.once('SIGTERM', quit)
  process.once('SIGINT', quit)
  function quit() { bridge.close(); process.exit(0) }
  bridge.listening.then(port => console.error(`kage app: listening on 127.0.0.1:${port}`), (e: NodeJS.ErrnoException) => die(e.code === 'EADDRINUSE' ? PORT_TAKEN : `The app could not start: ${e.message}`))
}

if (mode === 'serve') serve()
else if (mode === 'url') console.log(await signedInUrl())
else await (mode === 'stop' ? stop() : open())
