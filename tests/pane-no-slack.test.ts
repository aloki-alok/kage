import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { openStore } from '../src/runtime/store.ts'
import { slackConversation } from '../src/core/conversations.ts'

const PANE = new URL('../plugin/server.ts', import.meta.url).pathname
const TOKENS = { user: 'xoxp-FAKE-user', bot: 'xoxb-FAKE-bot', app: 'xapp-FAKE-app' }

async function until(what: string, look: () => boolean) {
  for (const end = Date.now() + 20_000; Date.now() < end;) { if (look()) return; await new Promise(r => setTimeout(r, 50)) }
  throw new Error(`no ${what}`)
}

async function pane(t: { after: (fn: () => unknown) => void }, o: { status: string; secrets?: object; dm?: string }) {
  const dir = mkdtempSync(join(tmpdir(), 'kage-pane-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1 }), { mode: 0o600 })
  if (o.secrets) writeFileSync(join(dir, 'secrets.json'), JSON.stringify(o.secrets), { mode: 0o600 })
  writeFileSync(join(dir, 'status'), `${o.status} 2026-12-24T00:00:00Z pid ${process.pid} as @kage\n`)
  const store = openStore(join(dir, 'kage.db'))
  if (o.dm) store.seen('dm', slackConversation({ channel: o.dm, ts: '' }, o.dm), 'DM with Kage', 1)
  store.close()
  const got: { type: string; text?: string }[] = []
  let link: Socket | undefined
  const hub = createServer(c => { link = c; c.on('data', b => got.push(...String(b).split('\n').filter(Boolean).map(l => JSON.parse(l) as { type: string }))) })
  await new Promise<void>(ok => hub.listen(join(dir, 'router.sock'), ok))
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [PANE], stderr: 'ignore', env: { PATH: process.env.PATH!, HOME: dir, KAGE_ENV: join(dir, 'env'), KAGE_THREAD: 'dm', KAGE_SLACK_API: 'http://127.0.0.1:9/api' } }))
  t.after(async () => { await client.close(); link?.destroy(); hub.close(); rmSync(dir, { recursive: true, force: true }) })
  await until('hello from the pane', () => got.some(m => m.type === 'hello'))
  const reply = async (args: object) => JSON.stringify(await client.callTool({ name: 'reply', arguments: args as Record<string, unknown> }))
  const notes = () => got.filter(m => m.type === 'note').map(m => m.text)
  return { client, got, reply, notes, send: (m: object) => link!.write(`${JSON.stringify(m)}\n`) }
}

test('a pane follows a hub that refused the tokens: no Slack sign-in, no Slack tools, its posts reach the app', async t => {
  const p = await pane(t, { status: 'refused', secrets: { slack: TOKENS } })
  const tools = (await p.client.listTools()).tools.map(x => x.name)
  assert.ok(tools.includes('reply') && !tools.includes('post_as_kage'), tools.join())
  const said = await p.reply({ channel: 'DKAGE', thread_ts: '', text: 'for the owner', private: true })
  assert.doesNotMatch(said, /isError":true/)
  await until('note', () => p.notes().includes('for the owner'))
})

test('a pane with no Slack at all keeps a private post too', async t => {
  const p = await pane(t, { status: 'local' })
  await p.reply({ channel: 'DKAGE', thread_ts: '', text: 'kept', private: true })
  await until('note', () => p.notes().includes('kept'))
})

test('a scheduled run in the main chat of a removed Slack can still answer there', async t => {
  const p = await pane(t, { status: 'local', dm: 'D0REALDM00' })
  p.send({ content: 'run the check', meta: { channel: 'D0REALDM00', thread_ts: '', place: 'DM with Kage', permalink: '' }, origin: { channel: 'D0REALDM00', ts: '' }, scheduled: true, job: 'j1', fromOwner: true })
  await new Promise(r => setTimeout(r, 1500))
  const said = await p.reply({ channel: 'D0REALDM00', thread_ts: '', text: 'the check is fine' })
  assert.doesNotMatch(said, /isError":true/, said)
  await until('note', () => p.notes().includes('the check is fine'))
})
