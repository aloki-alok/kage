#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, openSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { APP_BRIDGE_MARK, APP_PORT } from '../core/app-contract.ts'
import { appWindowCommand, CHROME_MAC } from '../core/app-window.ts'
import { appBridge } from '../runtime/app-bridge.ts'
import { appToken, readOwnerKey } from '../runtime/owner-key.ts'
import { DIR, SOCK, needHub, settings } from './home.ts'

const die = (msg: string): never => { console.error(msg); process.exit(1) }
const mode = process.argv[2] || 'open'
if (!['open', 'stop', 'serve'].includes(mode)) die('Usage: kage app [stop]')

const HERE = fileURLToPath(import.meta.url)
const DIST = join(dirname(dirname(dirname(HERE))), 'app', 'dist')
const LOG = join(DIR, 'app.log')
const PORT = settings().config.app?.port ?? APP_PORT
const BASE = `http://127.0.0.1:${PORT}`
const KEY = readOwnerKey(DIR) || die('Kage could not read its owner key. Run kage app in your own terminal, not from a Kage session.')
const FROM_OWNER = { authorization: `Bearer ${appToken(KEY)}` }
const PORT_TAKEN = `Another program holds port ${PORT}. Run kage config set app.port <a free port>, then kage app again.`

const refused = (e: unknown) => (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED'

type Reached = Response | 'nobody' | 'mute'

async function reach(method: 'GET' | 'POST', path: string, headers: Record<string, string> = {}): Promise<Reached> {
  try { return await fetch(BASE + path, { method, headers, signal: AbortSignal.timeout(3_000) }) } catch (e) {
    return refused(e) ? 'nobody' : 'mute'
  }
}

const said = (r: Reached) => (typeof r === 'string' ? 'nothing' : String(r.status))

async function whoHoldsPort(): Promise<'bridge' | 'other' | 'nobody'> {
  const ping = await reach('GET', '/api/ping')
  if (ping === 'nobody') return 'nobody'
  if (ping === 'mute') return 'other'
  return (await ping.text()) === JSON.stringify({ app: APP_BRIDGE_MARK }) ? 'bridge' : 'other'
}

async function startBridge() {
  const log = openSync(LOG, 'a', 0o600)
  const env = Object.fromEntries(['PATH', 'HOME', 'KAGE_ENV'].flatMap(k => (process.env[k] ? [[k, process.env[k]]] : [])))
  spawn(process.execPath, [...process.execArgv, HERE, 'serve'], { detached: true, stdio: ['ignore', log, log], env }).unref()
  for (let tries = 0; tries < 30; tries++) {
    await sleep(100)
    if ((await whoHoldsPort()) === 'bridge') return
  }
  die(`The app did not start. Its log is ${LOG}.`)
}

async function open() {
  if (!existsSync(join(DIST, 'index.html'))) die('The app is not built yet. Run npm --prefix app ci, then npm --prefix app run build, then kage app again.')
  needHub()
  const holder = await whoHoldsPort()
  if (holder === 'other') die(PORT_TAKEN)
  if (holder === 'nobody') await startBridge()
  const minted = await reach('POST', '/mint', FROM_OWNER)
  if (typeof minted !== 'string' && minted.status === 401) die(`The app on port ${PORT} was started with an older owner key. End it (lsof -ti :${PORT} gives its process id), then run kage app again.`)
  if (typeof minted === 'string' || !minted.ok) return die(`The app answered ${said(minted)}. Its log is ${LOG}.`)
  const { url } = (await minted.json()) as { url: string }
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
  if (holder === 'other') die(PORT_TAKEN)
  const stopped = await reach('POST', '/stop', FROM_OWNER)
  if (typeof stopped === 'string' || !stopped.ok) die(`The app did not stop (it answered ${said(stopped)}). End it with lsof -ti :${PORT}, then kill.`)
  console.log('Closed the app.')
}

function serve() {
  const bridge = appBridge({ port: PORT, sock: SOCK, ownerKey: KEY, dist: DIST, onStop: () => process.exit(0) })
  bridge.listening.then(port => console.error(`kage app: listening on 127.0.0.1:${port}`), (e: NodeJS.ErrnoException) => die(e.code === 'EADDRINUSE' ? PORT_TAKEN : `The app could not start: ${e.message}`))
}

if (mode === 'serve') serve()
else await (mode === 'stop' ? stop() : open())
