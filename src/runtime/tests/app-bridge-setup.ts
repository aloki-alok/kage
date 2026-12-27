import { mkdirSync, mkdtempSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { appToken } from '../owner-key.ts'
import type { AppRunner } from '../app-run.ts'
import { appBridge, type Limits } from '../app-bridge.ts'

export const KEY = 'b2'.repeat(32)
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')
export type Reply = { status: number; headers: Record<string, string | string[] | undefined>; body: string }

export function call(port: number, method: string, path: string, headers: Record<string, string> = {}, payload?: Buffer | string): Promise<Reply> {
  return new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, agent: false, headers: { host: `127.0.0.1:${port}`, ...headers } }, res => {
      let body = ''
      res.on('data', c => { body += c })
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, body }))
    })
    req.on('error', fail)
    req.end(payload)
  })
}

type HubAnswer = (q: Record<string, unknown>, gone?: (then: () => void) => void) => object | string | undefined | Promise<object>

export function fakeHub(dir: string, answer: HubAnswer) {
  const sock = join(dir, 'hub.sock')
  const asked: Record<string, unknown>[] = []
  const server = createServer(c => c.on('data', async b => {
    const q = JSON.parse(String(b).trim()) as Record<string, unknown>
    asked.push(q)
    const reply = await answer(q, then => void c.on('close', then))
    if (reply !== undefined) c.end((typeof reply === 'string' ? reply : JSON.stringify(reply)) + '\n')
  }))
  server.listen(sock)
  return { sock, asked, close: () => server.close() }
}

export async function setup(t: { after: (f: () => void) => void }, answer: HubAnswer = q => ({ type: q.type, lines: ['ok'] }), now = () => 1_000_000, run?: AppRunner, limits?: Limits, talk?: Parameters<typeof appBridge>[0]['talk']) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-app-'))
  const dist = join(dir, 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Kage</title>')
  writeFileSync(join(dir, 'owner.key'), KEY)
  const files = join(dir, 'files'), thread = join(files, 'C0TEST1_1.1')
  mkdirSync(thread, { recursive: true })
  writeFileSync(join(thread, 'F0TEST1-image.png'), PNG)
  writeFileSync(join(thread, 'F0TEST5-report.pdf'), '%PDF-1.7 fake report')
  writeFileSync(join(thread, 'F0TEST2-chart.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  symlinkSync(join(dir, 'owner.key'), join(thread, 'F0TEST3-key.png'))
  writeFileSync(join(thread, 'F0TEST4-huge.png'), '')
  truncateSync(join(thread, 'F0TEST4-huge.png'), 26 * 1024 * 1024)
  const hub = fakeHub(dir, answer)
  const stops: number[] = []
  const bridge = appBridge({ port: 0, sock: hub.sock, ownerKey: KEY, dist, files, code: 'test-code', now, onStop: () => stops.push(1), eventsEveryMs: 50, beatEveryMs: 40, ...run && { run }, ...limits && { limits }, ...talk && { talk } })
  const port = await bridge.listening
  t.after(() => { bridge.close(); hub.close() })
  const mint = async () => JSON.parse((await call(port, 'POST', '/mint', { authorization: `Bearer ${appToken(KEY)}` })).body) as { url: string }
  const signIn = async () => {
    const { url } = await mint()
    const opened = await call(port, 'GET', new URL(url).pathname + new URL(url).search)
    return String(opened.headers['set-cookie']).split(';')[0]!
  }
  return { port, hub, mint, signIn, stops, dist, talking: bridge.talking }
}
