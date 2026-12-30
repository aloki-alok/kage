import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { accessSync, chmodSync, constants, realpathSync, unlinkSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { delimiter } from 'node:path'
import { relayEligible, startSessionCall } from '../core/ssm.ts'

const INSTALL_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/usr/local/sessionmanagerplugin/bin']

export function findPlugin(pathEnv = process.env.PATH ?? '', skip: string[] = [], installDirs = INSTALL_DIRS): string | undefined {
  const real = (d: string) => { try { return realpathSync(d) } catch { return d } }
  for (const dir of [...pathEnv.split(delimiter).filter(Boolean), ...installDirs]) {
    if (skip.some(x => real(x) === real(dir))) continue
    const f = `${dir}/session-manager-plugin`
    try { accessSync(f, constants.X_OK); return f } catch {}
  }
}

type Clear = (key: string) => Promise<{ ok: true } | { ok: false; why: string }>
const NO_RELAY = 'no relay for this session'

async function decide(key: string | undefined, trusted: (key: string) => boolean, clear: Clear | undefined): Promise<{ why: string } | { key: string; cleared: boolean }> {
  if (!key) return { why: NO_RELAY }
  if (trusted(key)) return { key, cleared: false }
  const c = clear ? await clear(key) : undefined
  return c?.ok ? { key, cleared: true } : { why: c?.why ?? NO_RELAY }
}

function headerOf(line: string) {
  try {
    const j = JSON.parse(line) as { token?: unknown; args?: unknown }
    return typeof j.token === 'string' ? { token: j.token, args: j.args } : undefined
  } catch { return undefined }
}

function heldBack(s: Socket) {
  const early: Buffer[] = []
  let left = false
  const keep = (chunk: Buffer) => { early.push(chunk) }
  const end = () => { left = true }
  s.on('data', keep)
  s.once('end', end)
  return { gone: () => left || s.destroyed, release: () => { s.off('data', keep); s.off('end', end); s.pause(); return Buffer.concat(early) } }
}

const refuse = (s: Socket, why: string) => s.end(`error: ${why}\n`)

function runPlugin(s: Socket, p: ChildProcess, o: { first: Buffer[]; holds: (() => boolean) | undefined; everyMs: number; ended: (why: string) => void }) {
  let done = false
  const held = o.holds === undefined ? undefined : setInterval(() => { if (!o.holds!()) p.kill(p.killed ? 'SIGKILL' : 'SIGTERM') }, o.everyMs)
  const finish = (why: string) => { if (done) return false; done = true; clearInterval(held); o.ended(why); return true }
  p.on('error', e => { if (finish(`failed ${(e as NodeJS.ErrnoException).code}`)) refuse(s, 'the plugin did not start') })
  p.on('spawn', () => {
    s.write('ok\n')
    for (const chunk of o.first) if (chunk.length) p.stdin!.write(chunk)
    s.pipe(p.stdin!)
    p.stdout!.pipe(s, { end: false })
    s.resume()
  })
  p.stdin!.on('error', () => {})
  p.on('close', (code, sig) => { if (finish(`exit ${code ?? sig}`)) s.end() })
  s.on('close', () => { if (!done) p.kill() })
}

export function ssmRelay(o: { path: string; trusted: (key: string) => boolean; clear?: Clear; turnOf?: (key: string) => string | undefined; everyMs?: number; log: (...a: unknown[]) => void; plugin: string | undefined; max?: number }) {
  const tokens = new Map<string, string>()
  const keyOf = new Map<string, string>()
  let active = 0
  const server = createServer({ allowHalfOpen: true }, s => {
    s.on('error', () => {})
    let buf = ''
    const onData = async (chunk: Buffer) => {
      buf += chunk
      const i = buf.indexOf('\n')
      if (i < 0) { if (buf.length > 16384) { s.off('data', onData); refuse(s, 'header too long') } return }
      s.off('data', onData)
      const waiting = heldBack(s)
      const rest = Buffer.from(buf.slice(i + 1), 'binary')
      const h = headerOf(buf.slice(0, i))
      if (!h) return refuse(s, 'expected one JSON line: {token, args}')
      const said = await decide(tokens.get(h.token), o.trusted, o.clear)
      const early = waiting.release()
      if (waiting.gone()) return void s.destroy()
      if ('why' in said) return refuse(s, said.why)
      const { key } = said, turn = o.turnOf?.(key)
      if (said.cleared && o.turnOf && turn === undefined) return refuse(s, `${NO_RELAY}: the step that was cleared has ended`)
      const c = startSessionCall(h.args)
      if ('error' in c) { o.log('ssm relay refused for', key, c.error); return refuse(s, c.error) }
      if (!o.plugin) return refuse(s, "session-manager-plugin is not on the hub's PATH")
      if (active >= (o.max ?? 8)) return refuse(s, 'too many relays')
      active++
      const ended = (why: string) => { active--; o.log('ssm relay', c.region, c.target, 'for', key, why) }
      const holds = turn === undefined ? undefined : () => o.turnOf!(key) === turn
      runPlugin(s, spawn(o.plugin, c.args, { stdio: ['pipe', 'pipe', 'ignore'] }), { first: [rest, early], holds, everyMs: o.everyMs ?? 1000, ended })
    }
    s.on('data', onData)
  })
  try { unlinkSync(o.path) } catch {}
  const mask = process.umask(0o177)
  server.listen(o.path)
  process.umask(mask)
  chmodSync(o.path, 0o600)
  return {
    issue(key: string, ownerSession = false) {
      if (!relayEligible(key) || !(ownerSession || o.trusted(key) || o.clear)) return
      this.drop(key)
      const t = randomBytes(24).toString('hex')
      tokens.set(t, key); keyOf.set(key, t)
      return t
    },
    drop(key: string) { const t = keyOf.get(key); if (t) tokens.delete(t); keyOf.delete(key) },
    close() { server.close(); try { unlinkSync(o.path) } catch {} },
  }
}
