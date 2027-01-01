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
    const first = await kage(at.env, CODEX, 'thread', 'start', '--json', '--wait', '--timeout', '30s', 'say hello')
    assert.equal(first.status, 0, first.err + hub.log())
    const { key, state, replies } = JSON.parse(first.out)
    assert.match(key, /^mac:agent-codex-/)
    assert.equal(state, 'done')
    assert.match(replies.join(' '), /say hello/)
    assert.deepEqual(await asked(key), [['Codex', 'say hello']])
    const read = async () => JSON.parse((await kage(at.env, CODEX, 'thread', 'read', key, '--json')).out)
    const chat = await read()
    assert.equal(chat.key, key)
    assert.equal(chat.entries.find((e: { kind: string }) => e.kind === 'reply').text, replies[0])
    const ask = await kage(at.env, CODEX, 'thread', 'send', '--wait', '--json', '--timeout', '30s', key, 'PLEASE-ASK')
    assert.equal(ask.status, 0, ask.err)
    assert.deepEqual(JSON.parse(ask.out), { key, state: 'asks', question: 'Which colour?', replies: ['Which colour, red or blue?'] })
    assert.equal((await read()).question, 'Which colour?')

    const mine = await hub.act('start', { text: 'say mine' })
    await hub.said('say mine', 30_000, String(mine.key))
    const refused = await kage(at.env, CODEX, 'thread', 'send', String(mine.key), 'say not yours')
    assert.equal(refused.status, 1)
    assert.match(refused.err, /belongs to the owner/)
    assert.equal((await asked(String(mine.key))).length, 1)

    const risky = kage(at.env, CODEX, 'thread', 'send', '--wait', '--json', '--timeout', '40s', key, 'PLEASE-CARD')
    const card = await until('card for the owner', 30_000, async () => (await hub.cards())[0], hub.log)
    assert.equal((card as { key?: string }).key, key)
    const title = (card as { id: string; title: string }).title
    assert.deepEqual((await read()).needsYes, [title])
    const verdict = await hub.act('verdict', { id: card.id, behavior: 'allow' })
    assert.ok(!verdict.refused, JSON.stringify(verdict))
    const result = await risky
    assert.equal(result.status, 0, result.err)
    const answer = JSON.parse(result.out) as { state: string; replies: string[] }
    assert.equal(answer.state, 'done')
    assert.deepEqual(answer.replies, ['card answered deny', 'after the owner said yes'])

    const both = kage(at.env, CODEX, 'thread', 'send', '--wait', '--json', '--timeout', '40s', key, 'PLEASE-TWO-CARDS')
    const two = await until('two cards for the owner', 30_000, async () => { const rows = await hub.cards(); return rows.length === 2 && rows }, hub.log)
    for (const c of two) assert.ok(!(await hub.act('verdict', { id: c.id, behavior: 'allow' })).refused)
    assert.deepEqual(JSON.parse((await both).out).replies, ['asked twice', 'after the owner said yes and yes'])

    const own = await kage(at.env, {}, 'thread', 'start', '--wait', '--timeout', '30s', 'say from my terminal')
    assert.equal(own.status, 0, own.err)
    const mineToo = /Started (mac:(?!agent-)[\w-]+)/.exec(own.err)![1]!
    const again = await kage(at.env, {}, 'thread', 'send', '--wait', '--json', '--timeout', '15s', mineToo, 'say it again')
    assert.equal(JSON.parse(again.out).state, 'done', again.err)
  } finally {
    await hub.stop()
    rmSync(at.home, { recursive: true, force: true })
  }
})
