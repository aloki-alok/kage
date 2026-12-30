import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { BRIEF } from '../src/core/tests/sample-brief.ts'

const PANE = new URL('../plugin/server.ts', import.meta.url).pathname

async function until(what: string, look: () => boolean) {
  for (const end = Date.now() + 20_000; Date.now() < end;) { if (look()) return; await new Promise(r => setTimeout(r, 50)) }
  throw new Error(`no ${what}`)
}

async function refusedIn(t: { after: (fn: () => unknown) => void }, transcript: 'not yet written' | 'already there' | 'not named') {
  const dir = mkdtempSync(join(tmpdir(), 'kage-pane-ask-'))
  writeFileSync(join(dir, 'mine.md'), 'The owner decides: a release.')
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 1, owner: { decidePolicy: join(dir, 'mine.md') } }), { mode: 0o600 })
  writeFileSync(join(dir, 'status'), `local 2026-12-24T00:00:00Z pid ${process.pid} as @kage\n`)
  writeFileSync(join(dir, 'claude'), "#!/bin/sh\ncat > /dev/null\necho 'VERDICT: AGENT'\n", { mode: 0o755 })
  if (transcript === 'already there') writeFileSync(join(dir, 's.jsonl'), '')
  let link: Socket | undefined, linked = false
  const hub = createServer(c => { link = c; c.on('data', b => { linked ||= String(b).includes('"hello"') }) })
  await new Promise<void>(ok => hub.listen(join(dir, 'router.sock'), ok))
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [PANE], stderr: 'ignore', env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, KAGE_ENV: join(dir, 'env'), KAGE_THREAD: 'mac:5.5', ...transcript !== 'not named' && { KAGE_TRANSCRIPT: join(dir, 's.jsonl') } } }))
  t.after(async () => { await client.close(); link?.destroy(); hub.close(); rmSync(dir, { recursive: true, force: true }) })
  await until('hello from the pane', () => linked)
  link!.write(`${JSON.stringify({ type: 'task', content: 'From the owner, typed in the Kage app: build it', fromOwner: true, meta: { channel: 'mac', thread_ts: '5.5', place: 'your Mac', permalink: '' }, origin: { channel: 'mac', ts: '5.5' } })}\n`)
  await new Promise(r => setTimeout(r, 1000))
  const said = await client.callTool({ name: 'reply', arguments: { channel: 'mac', thread_ts: '5.5', text: 'Build it?', waiting: 'Build it?', waiting_on: 'owner', brief: BRIEF } })
  return said.isError === true
}

test('a pane whose session is new judges its owner asks by the policy the setting names', async t => {
  assert.equal(await refusedIn(t, 'not yet written'), true)
})

for (const transcript of ['already there', 'not named'] as const)
  test(`a pane leaves the ask to the owner when its session file is ${transcript}`, async t => {
    assert.equal(await refusedIn(t, transcript), false)
  })
