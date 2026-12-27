#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process'
import { accessSync, chmodSync, constants, existsSync, openSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { appWindowCommand, CHROME_MAC } from '../core/app-window.ts'
import { appRunner } from '../runtime/app-run.ts'
import { appBridge } from '../runtime/app-bridge.ts'
import { appIsBuilt, buildAlone, codeOf, ensureAppBuilt } from '../runtime/app-build.ts'
import { appCandidates, askBridge, bridgesOf, endBridges, holdControl, portFree, rememberedPort, rememberPort, replaceOthers, type Ask, type Told } from '../runtime/app-control.ts'
import { askSocket } from '../runtime/hub-client.ts'
import { appToken, readOwnerKey } from '../runtime/owner-key.ts'
import { DIR, HUB_LOG, SOCK, notRunning, settings, settingsExist } from './home.ts'

const mode = process.argv[2] || 'open'
const die = (msg: string, inMacApp = msg): never => { console.error(mode === 'url' ? inMacApp : msg); process.exit(1) }
if (!['open', 'url', 'stop', 'reload', 'bridge'].includes(mode)) die('Usage: kage app [stop]')

const HERE = fileURLToPath(import.meta.url)
const ROOT = dirname(dirname(dirname(HERE)))
const APP = join(ROOT, 'app')
const DIST = join(APP, 'dist')
const LOG = join(DIR, 'app.log')
const CONFIGURED = settings().config.app?.port
const FROM = Number(process.env.KAGE_APP_PORT_FROM) || undefined
const NO_KEY = settingsExist() ? 'Kage could not read its owner key. If Kage has never run, run kage start first. Inside a Kage session this cannot work: run kage app in your own terminal.' : 'Kage is not set up yet. Run kage setup first. To go without Slack, press s at the Slack step.'
const KEY = readOwnerKey(DIR) || die(NO_KEY, 'Kage could not read its key, the file owner.key in your Kage settings folder. Delete that file, then restart this computer.')
const TOKEN = appToken(KEY)
const PORT_TAKEN = `Another program holds port ${CONFIGURED}. Run kage config set app.port <a free port>, then kage app again.`
const PORT_TAKEN_IN_APP = `Another program uses port ${CONFIGURED}, which Kage needs. Quit that program, then press Try again.`
const portTaken = () => die(PORT_TAKEN, PORT_TAKEN_IN_APP)

function closeFolder() {
  const bits = statSync(DIR).mode
  if (!(bits & 0o077)) return
  try { chmodSync(DIR, bits & 0o700) } catch (e) {
    if (bits & 0o022) die(`Other accounts can write to your Kage settings folder, and Kage could not close it: ${(e as Error).message}`, 'Other accounts can write to Kage’s settings folder. Close it to them, then press Try again.')
    console.error(`kage app: could not close the settings folder to other accounts: ${(e as Error).message}`)
  }
}
closeFolder()

const ownEnv = (...keys: string[]) => Object.fromEntries(keys.flatMap(k => (process.env[k] ? [[k, process.env[k]]] : [])))

type Answer = Awaited<ReturnType<typeof askBridge>>

const QUICK_MS = 1_000, PATIENCE_MS = 7_000
const ask = (what: Ask, waitMs = QUICK_MS) => askBridge(DIR, TOKEN, what, waitMs)
const running = () => ask('status')
const stuck = () => die('The app stopped answering and would not end. Restart this computer, then run kage app.', 'Kage’s screen stopped answering. Restart this computer, then open Kage.')

async function gone() {
  for (const until = Date.now() + 3_000; Date.now() < until && await running();) await sleep(100)
}

const stale = (told: Told) => told.refused || told.code !== codeOf(HERE) || Boolean(CONFIGURED && told.port && told.port !== CONFIGURED)
const usable = (told: Answer) => Boolean(told && told !== 'silent' && !stale(told))

async function retire(first: Told | 'silent') {
  const since = Date.now(), suspects = await bridgesOf(DIR, ['bridge'])
  const told = first === 'silent' ? await ask('status', Math.max(QUICK_MS, PATIENCE_MS - (Date.now() - since))) : first
  if (!told) return false
  if (told !== 'silent' && told.talking && told.port) return true
  if (usable(told)) return told !== 'silent' && Boolean(told.port)
  if (told === 'silent') {
    if (!suspects.length || await endBridges(DIR, ['bridge'], suspects)) stuck()
    return false
  }
  if (!told.refused) {
    await ask('stop')
    await gone()
  }
  if (await endBridges(DIR, ['bridge'], suspects)) stuck()
  return false
}

function writableLog() {
  try {
    accessSync(DIR, constants.W_OK)
    return openSync(LOG, 'a', 0o600)
  } catch {
    return die('Kage cannot write to its settings folder. Let your account write to it, then run kage app again.', 'Kage cannot write to its settings folder. Let your account write to it, then press Try again.')
  }
}

async function startBridge() {
  const log = writableLog()
  const env = ownEnv('PATH', 'HOME', 'KAGE_ENV', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'CLAUDE_CONFIG_DIR', 'KAGE_APP_PORT', 'KAGE_APP_PORT_FROM')
  const child = spawn(process.execPath, [...process.execArgv, HERE, 'bridge'], { detached: true, stdio: ['ignore', log, log], env })
  child.unref()
  for (const until = Date.now() + 7_000; Date.now() < until && !child.exitCode;) {
    await sleep(100)
    const told = await running()
    if (told && told !== 'silent' && told.port && usable(told)) return
  }
  if (CONFIGURED && !await portFree(CONFIGURED)) portTaken()
  die(`The app did not start. Its log is ${LOG}.`, 'Kage did not start. Press Try again.')
}

async function ensureBridge() {
  const told = await running()
  if (told && !usable(told)) {
    if (await retire(told)) return
  } else if (told && told !== 'silent' && told.port) return
  await startBridge()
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

async function buildPage() {
  const built = appIsBuilt(APP) ? { ready: true } : await buildAlone(join(DIR, 'app.build'), () => ensureAppBuilt(APP, buildStep), { waiting: () => console.error('Another start is building the app page. This one waits for it.') }).catch((e: Error) => ({ failed: e.message }))
  if ('failed' in built) die(`I could not build the app page: ${built.failed}. Its output is above.`, 'Kage could not build its screen. Install the newest Kage app.')
  if (!existsSync(join(DIST, 'index.html'))) die('The app page is missing from this install. Run the install line again, then kage app.', 'This copy of Kage is missing its screen. Install the newest Kage app.')
}

async function signedInUrl() {
  await startHub()
  await buildPage()
  await ensureBridge()
  const minted = await ask('mint', 4_000)
  return (minted !== 'silent' && minted?.url) || die(`The app did not answer as expected. Its log is ${LOG}.`, 'Kage did not answer as expected. Press Try again.')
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

const CLOSED = join(DIR, 'app.closed')
const lastClosed = () => statSync(CLOSED, { throwIfNoEntry: false })?.mtimeMs

function noteClosed() {
  try { writeFileSync(CLOSED, '', { mode: 0o600 }) } catch (e) { console.error(`kage app: could not note that the app was closed: ${(e as Error).message}`) }
}

async function reload() {
  const before = lastClosed(), closedSince = () => lastClosed() !== before
  await buildPage()
  const told = await running()
  if (!told || told === 'silent' || told.refused || !told.port || usable(told)) return
  if (await retire(told) || closedSince()) return
  await startBridge()
  if (closedSince()) await ask('stop')
}

async function stop() {
  noteClosed()
  const suspects = await bridgesOf(DIR, ['serve', 'bridge'])
  const told = await running()
  if (told && told !== 'silent' && !told.refused) {
    await ask('stop')
    await gone()
  }
  if (await endBridges(DIR, ['serve', 'bridge'], suspects) || (told === 'silent' && !suspects.length)) stuck()
  if (!told && !suspects.length) {
    if (CONFIGURED && !await portFree(CONFIGURED)) portTaken()
    return console.log('The app is not open.')
  }
  console.log('Closed the app.')
}

function talkSettings() {
  const { config, secrets } = settings()
  return { talk: config.talk ?? {}, name: config.name ?? 'kage', ...typeof secrets.claudeToken === 'string' && { claudeToken: secrets.claudeToken } }
}

function bridgeOptions(onStop: () => void) {
  const run = appRunner({ command: join(ROOT, 'setup.sh'), env: { ...ownEnv('HOME', 'KAGE_ENV', 'USER', 'LANG', 'TMPDIR', 'SSH_AUTH_SOCK', 'XDG_CONFIG_HOME', 'CLAUDE_CONFIG_DIR'), PATH: `${dirname(process.execPath)}:${process.env.PATH ?? '/usr/bin:/bin'}:${process.env.HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin` } })
  return { sock: SOCK, ownerKey: KEY, dist: DIST, code: codeOf(HERE), files: join(DIR, 'files'), onStop, run, talk: { room: join(DIR, 'talk'), settings: talkSettings } }
}

async function listenSomewhere(options: ReturnType<typeof bridgeOptions>) {
  let busy: unknown
  for (const candidate of appCandidates({ configured: CONFIGURED, remembered: rememberedPort(DIR), from: FROM })) {
    const app = appBridge({ ...options, port: candidate })
    try { return { app, port: await app.listening } } catch (e) {
      app.close()
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e
      busy = e
    }
  }
  throw busy
}

async function mint(port: number): Promise<Told> {
  const minted = await fetch(`http://127.0.0.1:${port}/mint`, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}` }, signal: AbortSignal.timeout(3_000) })
  return minted.ok ? Object(await minted.json()) : {}
}

async function bridge() {
  let serving: Awaited<ReturnType<typeof listenSomewhere>> | undefined
  const options = bridgeOptions(quit)
  async function answer(ask: Ask): Promise<Told> {
    if (ask === 'mint' && serving) return mint(serving.port)
    if (ask === 'stop') setTimeout(quit, 50)
    return { code: options.code, port: serving?.port, talking: serving?.app.talking() }
  }
  let control = await holdControl(DIR, TOKEN, answer)
  if (!control) return console.error('kage app: another bridge holds app.sock')
  function quit() { serving?.app.close(); control?.close(); process.exit(0) }
  process.once('SIGTERM', quit)
  process.once('SIGINT', quit)
  control = await replaceOthers(DIR, control, TOKEN, answer)
  if (!control) return console.error('kage app: another bridge holds app.sock')
  serving = await listenSomewhere(options).catch((e: NodeJS.ErrnoException) => die(e.code === 'EADDRINUSE' ? PORT_TAKEN : `The app could not start: ${e.message}`))
  const { port } = serving
  try { rememberPort(DIR, port) } catch (e) { console.error(`kage app: could not remember port ${port}: ${(e as Error).message}`) }
  console.error(`kage app: listening on 127.0.0.1:${port}`)
}

if (mode === 'bridge') await bridge()
else if (mode === 'reload') await reload()
else if (mode === 'url') console.log(await signedInUrl())
else await (mode === 'stop' ? stop() : open())
