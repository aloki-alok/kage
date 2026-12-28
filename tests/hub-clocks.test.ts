import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { emptyInstall, until } from './local-hub.ts'

const ROUTER = new URL('../src/hub/router.ts', import.meta.url).pathname
const JOBS = new URL('../src/runtime/jobs.ts', import.meta.url).href
const SECOND = 1_000, MINUTE = 60 * SECOND, HOUR = 60 * MINUTE

const asData = (source: string) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
const SPY = asData(`
  import { runJobs as run } from '${JOBS}'
  export * from '${JOBS}'
  export function runJobs(jobs, watch) {
    process.stderr.write('[jobs] ' + JSON.stringify(jobs.map(j => [j.name, j.every])) + '\\n')
    return run(jobs, watch)
  }`)
const PRELOAD = asData(`
  import { registerHooks } from 'node:module'
  registerHooks({ resolve(specifier, context, next) {
    const found = next(specifier, context)
    return found.url === '${JOBS}' && !context.parentURL.startsWith('data:') ? { url: '${SPY}', shortCircuit: true } : found
  } })`)

type Setup = { config?: object; secrets?: object; env?: Record<string, string> }

async function clocksOf({ config = {}, secrets, env = {} }: Setup) {
  const at = emptyInstall()
  const write = (file: string, value: object) => { writeFileSync(join(at.dir, file), JSON.stringify(value)); chmodSync(join(at.dir, file), 0o600) }
  write('config.json', { version: 1, report: { enabled: false }, ...config })
  if (secrets) write('secrets.json', secrets)
  const { KAGE_TELEMETRY: _, ...base } = at.env
  let out = ''
  const hub = spawn(process.execPath, ['--import', PRELOAD, ROUTER], { cwd: at.home, detached: true, env: { ...base, KAGE_CLAUDE: '/bin/false', ...env } })
  const exited = new Promise(ok => hub.on('exit', ok))
  for (const stream of [hub.stdout, hub.stderr]) stream.on('data', b => { out += b })
  try {
    await until('listening hub', 45_000, async () => out.includes('[kage] listening as '), () => out)
  } finally {
    try { process.kill(-hub.pid!, 'SIGKILL') } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
    await exited
    rmSync(at.home, { recursive: true, force: true })
  }
  const listed = out.split('\n').filter(l => l.startsWith('[jobs] '))
  assert.equal(listed.length, 1, out)
  assert.ok(out.indexOf('[jobs] ') < out.indexOf('[kage] listening as '), 'the jobs start before the hub listens')
  return JSON.parse(listed[0]!.slice('[jobs] '.length)) as [string, number][]
}

const freePort = () => new Promise<number>(ok => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address() as { port: number }
    server.close(() => ok(port))
  })
})

function expected(on: { autoUpdate: boolean; whatsappMinutes?: number; sdk: boolean; telemetry: boolean }): [string, number][] {
  return [
    ['doctor', HOUR], ['schedules', 20 * SECOND], ['sweep', MINUTE], ['quiet turns', MINUTE], ['limit pause', 20 * SECOND],
    ['monitor health', 10 * MINUTE], ['daily note', 10 * MINUTE], ['self-update', MINUTE],
    ...on.autoUpdate ? [['auto-update', 6 * HOUR] as [string, number]] : [],
    ['auto-release', HOUR], ['hub-log', HOUR], ['kagelets', MINUTE], ['gmail watch', 10 * MINUTE], ['lapsed yes', MINUTE], ['app-keep', 30 * SECOND],
    ['dream', 10 * MINUTE], ['kagelet dreams', 10 * MINUTE], ['progress', MINUTE], ['retro', 10 * MINUTE],
    ...on.whatsappMinutes ? [['whatsapp bridge', on.whatsappMinutes * MINUTE] as [string, number]] : [],
    ['phones up', MINUTE], ['app page', MINUTE],
    ...process.platform === 'darwin' ? [['app reload', MINUTE] as [string, number]] : [],
    ['low disk', 5 * MINUTE],
    ...on.sdk ? [['job tools', 10 * MINUTE] as [string, number]] : [],
    ['kagelet messages', 20 * SECOND], ['events', HOUR],
    ...on.telemetry ? [['telemetry', MINUTE], ['plan usage', 15 * MINUTE], ['shape', HOUR]] as [string, number][] : [],
  ]
}

const WAHA = { waha: { WAHA_API_KEY: 'FAKE-waha-key', WHATSAPP_HOOK_HMAC_KEY: 'FAKE-hmac-key' } }

test('a fresh install runs these clocks, in this order', { timeout: 60_000 }, async () => {
  const clocks = await clocksOf({ config: { telemetry: { endpoint: 'http://127.0.0.1:9' } } })
  assert.deepEqual(clocks, expected({ autoUpdate: true, sdk: true, telemetry: true }))
})

test('with auto-update, telemetry, the SDK and WhatsApp off, their clocks are gone and the rest keep their order', { timeout: 60_000 }, async () => {
  const clocks = await clocksOf({
    config: { autoUpdate: false, harness: { runtime: 'tmux' }, connectors: { whatsapp: { on: false } } },
    secrets: WAHA, env: { KAGE_TELEMETRY: 'off' },
  })
  assert.deepEqual(clocks, expected({ autoUpdate: false, sdk: false, telemetry: false }))
})

test('WhatsApp adds its bridge clock at the set period, and tripwires add none', { timeout: 60_000 }, async () => {
  const clocks = await clocksOf({
    config: { connectors: { whatsapp: { wahaUrl: 'http://127.0.0.1:9', hookPort: await freePort(), checkMinutes: 7 } }, tripwires: { on: true } },
    secrets: WAHA, env: { KAGE_TELEMETRY: 'off' },
  })
  assert.deepEqual(clocks, expected({ autoUpdate: true, whatsappMinutes: 7, sdk: true, telemetry: false }))
})
