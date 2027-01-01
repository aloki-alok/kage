import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { emptyInstall, startHub, until } from './local-hub.ts'

const SETUP = new URL('../setup.sh', import.meta.url).pathname
const CODEX = { CODEX_THREAD_ID: 't1' }

function kage(env: Record<string, string>, shell: Record<string, string>, ...args: string[]) {
  return new Promise<{ status: number | null; out: string; err: string }>(done => {
    const ran = spawn('bash', [SETUP, ...args], { env: { ...env, NO_COLOR: '1', ...shell } })
    let out = '', err = ''
    ran.stdout.on('data', b => { out += b })
    ran.stderr.on('data', b => { err += b })
    ran.on('close', status => done({ status, out, err }))
  })
}

test('from a Codex shell Kage answers Codex by name, sends a risky step to the owner, and keeps the chats of the owner closed', { timeout: 120_000 }, async () => {
  const at = emptyInstall(), hub = await startHub(at)
  const asked = async (key: string) => (await hub.get<{ entries: { kind: string; who?: string; text: string }[] }>(`/api/chat?key=${encodeURIComponent(key)}`)).entries.filter(e => e.kind === 'asked').map(e => [e.who, e.text])
  try {
    const first = await kage(at.env, CODEX, 'thread', 'start', '--wait', '--timeout', '30s', 'say hello')
    assert.equal(first.status, 0, first.err + hub.log())
    assert.match(first.out, /say hello/)
    const key = /mac:agent-codex-[\w-]+/.exec(first.err)![0]
    assert.deepEqual(await asked(key), [['Codex', 'say hello']])

    const mine = await hub.act('start', { text: 'say mine' })
    await hub.said('say mine', 30_000, String(mine.key))
    const refused = await kage(at.env, CODEX, 'thread', 'send', String(mine.key), 'say not yours')
    assert.equal(refused.status, 1)
    assert.match(refused.err, /belongs to the owner/)
    assert.equal((await asked(String(mine.key))).length, 1)

    const risky = kage(at.env, CODEX, 'thread', 'send', '--wait', '--timeout', '40s', key, 'PLEASE-CARD')
    const card = await until('card for the owner', 30_000, async () => (await hub.cards())[0], hub.log)
    assert.equal((card as { key?: string }).key, key)
    const verdict = await hub.act('verdict', { id: card.id, behavior: 'allow' })
    assert.ok(!verdict.refused, JSON.stringify(verdict))
    assert.equal((await risky).status, 0)

    const own = await kage(at.env, {}, 'thread', 'start', '--wait', '--timeout', '30s', 'say from my terminal')
    assert.equal(own.status, 0, own.err)
    assert.match(own.err, /Started mac:(?!agent-)/)
  } finally {
    await hub.stop()
    rmSync(at.home, { recursive: true, force: true })
  }
})
