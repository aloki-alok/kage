import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, readdirSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { APP_PORT } from '../core/app-contract.ts'
import { PORTS } from '../core/connect.ts'
import { askSocket, HUB_GONE } from './hub-client.ts'
import { takeLock } from './hub-lock.ts'
import { sameSecret } from './owner-key.ts'

export type Ask = 'status' | 'mint' | 'stop'
export type Told = { code?: string; port?: number; url?: string; refused?: true }

const RESERVED = new Set<number>([...Object.values(PORTS), 8443, 8444, 8796, 8799, 8801])
const FIRST_SPARE = 8810, SPARES = 40

export function appCandidates({ configured, remembered, from }: { configured?: number; remembered?: number; from?: number }): number[] {
  if (configured) return [configured]
  const spare = from ? from + 1 : FIRST_SPARE
  const all = [remembered, from ?? APP_PORT, ...Array.from({ length: SPARES }, (_, i) => spare + i), 0]
  return [...new Set(all.filter((p): p is number => p !== undefined && !RESERVED.has(p)))]
}

const controlSock = (dir: string) => join(dir, 'app.sock')
const portFile = (dir: string) => join(dir, 'app.port')

export function rememberedPort(dir: string): number | undefined {
  let port = NaN
  try { port = Number(readFileSync(portFile(dir), 'utf8')) } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.error(`kage app: could not read the remembered port: ${(e as Error).message}`)
  }
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : undefined
}

export const rememberPort = (dir: string, port: number) => writeFileSync(portFile(dir), String(port), { mode: 0o600 })

export const portFree = (port: number) => new Promise<boolean>(done => {
  const probe = createServer()
  probe.once('error', () => done(false)).listen(port, '127.0.0.1', () => probe.close(() => done(true)))
})

export async function askBridge(dir: string, token: string, ask: Ask, waitMs = 1_000): Promise<Told | 'silent' | undefined> {
  try {
    return await askSocket<Told>(controlSock(dir), { token, ask }, waitMs)
  } catch (e) {
    const why = (e as Error).message
    if (!HUB_GONE.has(why)) throw e
    return why === 'silent' ? 'silent' : undefined
  }
}

function asked(line: string): { token?: unknown; ask?: unknown } {
  try { return Object(JSON.parse(line)) } catch (e) { if (e instanceof SyntaxError) return {}; throw e }
}

function serveOne(client: Socket, token: string, answer: (ask: Ask) => Promise<Told>) {
  let heard = ''
  const reply = (told: Told) => client.end(`${JSON.stringify(told)}\n`)
  client.on('error', () => client.destroy())
  client.on('data', chunk => {
    heard += chunk
    if (heard.length > 4096) return client.destroy()
    if (!heard.includes('\n')) return
    const said = asked(heard.slice(0, heard.indexOf('\n')))
    if (!sameSecret(said.token, token)) return reply({ refused: true })
    const ask = (['status', 'mint', 'stop'] as const).find(a => a === said.ask)
    if (!ask) return reply({ refused: true })
    answer(ask).then(reply, e => { console.error(`kage app: ${String(e)}`); client.destroy() })
  })
}

export async function holdControl(dir: string, token: string, answer: (ask: Ask) => Promise<Told>) {
  const held = await takeLock(controlSock(dir), client => serveOne(client, token, answer))
  if (held) chmodSync(controlSock(dir), 0o600)
  return held
}

const HAS_PROC = existsSync('/proc/self/fd')

const linked = (path: string) => {
  try { return readlinkSync(path) } catch { return '' }
}

const quietly = (command: string, args: string[]) => {
  try { return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return '' }
}

function writingTo(log: string): number[] {
  if (HAS_PROC) return readdirSync('/proc').filter(n => /^\d+$/.test(n) && linked(`/proc/${n}/fd/1`) === log).map(Number)
  return quietly('/usr/sbin/lsof', ['-t', '--', log]).split('\n').filter(Boolean).map(Number)
}

const commandOf = (pid: number) => HAS_PROC
  ? linked(`/proc/${pid}/cwd`) && readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ').trim()
  : quietly('/bin/ps', ['-o', 'command=', '-p', String(pid)])

function holding(sock: string): number[] {
  if (!HAS_PROC) return quietly('/usr/sbin/lsof', ['-t', '--', sock]).split('\n').filter(Boolean).map(Number)
  const bound = readFileSync('/proc/net/unix', 'utf8').split('\n').filter(line => line.endsWith(` ${sock}`))
  const inodes = new Set(bound.map(line => `socket:[${line.trim().split(/\s+/)[6]}]`))
  const open = (pid: string) => { try { return readdirSync(`/proc/${pid}/fd`) } catch { return [] } }
  return readdirSync('/proc').filter(pid => /^\d+$/.test(pid) && open(pid).some(fd => inodes.has(linked(`/proc/${pid}/fd/${fd}`)))).map(Number)
}

function alive(pid: number) {
  try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code !== 'ESRCH' }
}

type Mode = 'serve' | 'bridge'

export function bridgesOf(dir: string, modes: readonly Mode[]): number[] {
  const log = join(dir, 'app.log'), shape = new RegExp(`src/cli/app\\.ts (${modes.join('|')})$`)
  const found = new Set([...holding(controlSock(dir)), ...existsSync(log) ? writingTo(realpathSync(log)) : []])
  return [...found].filter(pid => pid !== process.pid && shape.test(commandOf(pid)))
}

function send(pid: number, signal: NodeJS.Signals) {
  try { process.kill(pid, signal) } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ESRCH') throw e }
}

async function signalled(pids: number[], signal: NodeJS.Signals, waitMs: number) {
  for (const pid of pids) send(pid, signal)
  for (const until = Date.now() + waitMs; Date.now() < until && pids.some(alive);) await sleep(100)
  return pids.filter(alive)
}

export async function endBridges(dir: string, modes: readonly Mode[], suspects = bridgesOf(dir, modes)): Promise<number> {
  const still = (pids: number[]) => { const now = bridgesOf(dir, modes); return pids.filter(pid => now.includes(pid)) }
  const stuck = await signalled(still(suspects), 'SIGTERM', 2_000)
  return (await signalled(still(stuck), 'SIGKILL', 1_000)).length
}
