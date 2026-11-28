import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { threadRotator } from '../thread-rotate.ts'
import { taskAsOther } from '../../core/gate.ts'

const KEY = 'CTEST1:1.1'
const turn = (tokens: number, said?: string) => JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 1, cache_read_input_tokens: tokens - 1 },
  content: said ? [{ type: 'tool_use', name: 'mcp__kage__reply', input: { text: said } }] : [] } }) + '\n'
const task = (deltaOf?: string) => ({ ...taskAsOther({ content: 'Task from Sam: next', meta: { channel: 'CTEST1', thread_ts: '1.1', place: '#test', permalink: '' }, origin: { channel: 'CTEST1', ts: '2.2' } }), ...(deltaOf && { deltaOf }) })

function rig(tokens: number, compactionLimit = 0) {
  const project = mkdtempSync(join(tmpdir(), 'kage-rotate-'))
  const ids: Record<string, string> = { [KEY]: 'S1', [`${KEY}#side-x`]: 'S9' }
  writeFileSync(join(project, 'S1.jsonl'), turn(tokens, 'first post'))
  writeFileSync(join(project, 'S9.jsonl'), turn(900_000))
  const resets: string[] = []
  const events: [string, string, string, string][] = []
  const kept = new Map<string, unknown>()
  const state = { load: (name: string) => kept.get(name), save: (name: string, value: unknown) => { kept.set(name, value) } }
  let ready: 'ready' | 'busy' | 'blocked' = 'ready'
  const options = {
    project, state, compactionLimit: () => compactionLimit, limit: () => 200_000, carry: () => ({ count: 5, chars: 500 }),
    idOf: (k: string) => ids[k], hasTranscript: (id: string) => id !== 'S0', ready: () => ready,
    reset: (k: string) => { resets.push(k); delete ids[k] },
    event: (key: string, kind: 'compaction' | 'session.rotate', detail: string, id: string) => { events.push([key, kind, detail, id]) },
  }
  const r = threadRotator(options)
  return { r, options, project, resets, ids, events, setReady: (s: typeof ready) => { ready = s }, done: () => rmSync(project, { recursive: true, force: true }) }
}

test('repeated compaction below the token limit rotates only at the next safe task boundary', () => {
  const t = rig(170_000, 2)
  try {
    t.setReady('busy')
    t.r.compacted(KEY, 'S1', 'compact-1')
    appendFileSync(join(t.project, 'S1.jsonl'), turn(45_000))
    t.r.compacted(KEY, 'S1', 'compact-2')
    assert.equal(t.r.before(KEY, task()).content, 'Task from Sam: next')
    assert.deepEqual(t.resets, [])
    t.setReady('ready')
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: false })
    const next = t.r.before(KEY, task())
    assert.match(next.content, /new session[^]*S1\.jsonl/)
    assert.deepEqual(t.resets, [KEY])
    assert.deepEqual(t.events.at(-1), [KEY, 'session.rotate', 'reason=compactions compactions=2', 'S1'])
    t.ids[KEY] = 'S2'
    writeFileSync(join(t.project, 'S2.jsonl'), turn(45_000))
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S2', resumable: true })
    assert.equal(t.r.before(KEY, task()).content, 'Task from Sam: next')
  } finally { t.done() }
})

test('compaction counts survive a hub restart without counting a repeated frame or an old session', () => {
  const t = rig(45_000, 2)
  try {
    t.r.compacted(KEY, 'S1', 'compact-1')
    const restarted = threadRotator(t.options)
    restarted.compacted(KEY, 'S1', 'compact-1')
    restarted.compacted(KEY, 'old-session', 'compact-old')
    assert.deepEqual(restarted.sessionOf(KEY), { id: 'S1', resumable: true })
    restarted.compacted(KEY, 'S1', 'compact-2')
    assert.deepEqual(restarted.sessionOf(KEY), { id: 'S1', resumable: false })
    assert.deepEqual(t.events.filter(e => e[1] === 'compaction').map(e => e[2]), ['count=1', 'count=2'])
  } finally { t.done() }
})

test('the compaction trigger preserves blocked tasks, deltas and side lanes, and can stay disabled', () => {
  const t = rig(45_000, 2)
  try {
    for (const [key, id] of [[KEY, 'S1'], [`${KEY}#side-x`, 'S9']] as const) {
      t.r.compacted(key, id, 'compact-1')
      t.r.compacted(key, id, 'compact-2')
    }
    t.setReady('blocked')
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: true })
    assert.equal(t.r.before(KEY, task()).content, 'Task from Sam: next')
    t.setReady('ready')
    assert.equal(t.r.before(KEY, task('S1')).content, 'Task from Sam: next')
    assert.equal(t.r.before(`${KEY}#side-x`, task()).content, 'Task from Sam: next')
    const disabled = threadRotator({ ...t.options, compactionLimit: () => 0 })
    assert.deepEqual(disabled.sessionOf(KEY), { id: 'S1', resumable: true })
    assert.equal(disabled.before(KEY, task()).content, 'Task from Sam: next')
    assert.deepEqual(t.resets, [])
    assert.match(t.r.before(KEY, task('S0')).content, /S0\.jsonl/)
    assert.deepEqual(t.resets, [])
  } finally { t.done() }
})

test('a thread past the limit starts a new session with the carry, and reports itself not resumable so the thread is sent whole', () => {
  const t = rig(250_000)
  try {
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: false })
    const out = t.r.before(KEY, task())
    assert.deepEqual(t.resets, [KEY])
    assert.match(out.content, /new session[^]*S1\.jsonl[^]*> first post\nTask from Sam: next$/)
  } finally { t.done() }
})

test('a thread under the limit, a busy one, a side lane and a missing session keep their session', () => {
  const t = rig(150_000)
  try {
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: true })
    assert.equal(t.r.before(KEY, task()).content, 'Task from Sam: next')
    assert.equal(t.r.before(`${KEY}#side-x`, task()).content, 'Task from Sam: next')
    assert.equal(t.r.before('CTEST1:9.9', task()).content, 'Task from Sam: next')
    appendFileSync(join(t.project, 'S1.jsonl'), turn(300_000))
    t.setReady('busy')
    assert.equal(t.r.before(KEY, task()).content, 'Task from Sam: next')
    assert.deepEqual(t.resets, [])
  } finally { t.done() }
})

test('a task built as a delta for the live session stays in it, even if another task crossed the limit meanwhile', () => {
  const t = rig(150_000)
  try {
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: true })
    appendFileSync(join(t.project, 'S1.jsonl'), turn(300_000))
    assert.equal(t.r.before(KEY, task('S1')).content, 'Task from Sam: next')
    assert.deepEqual(t.resets, [])
    assert.match(t.r.before(KEY, task()).content, /new session/)
    assert.deepEqual(t.resets, [KEY])
  } finally { t.done() }
})

test('a due session that is busy stays resumable, so the thread is not sent whole into a session that holds it', () => {
  const t = rig(250_000)
  try {
    t.setReady('busy')
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: true })
    t.setReady('ready')
    assert.deepEqual(t.r.sessionOf(KEY), { id: 'S1', resumable: false })
  } finally { t.done() }
})

test('a delta built for a session that has since changed gets the carry from that old session, and resets nothing', () => {
  const t = rig(150_000)
  try {
    writeFileSync(join(t.project, 'S0.jsonl'), turn(250_000, 'old post'))
    const out = t.r.before(KEY, task('S0'))
    assert.match(out.content, /new session[^]*S0\.jsonl[^]*> old post\nTask from Sam: next$/)
    assert.deepEqual(t.resets, [])
    delete t.ids[KEY]
    assert.match(t.r.before(KEY, task('S0')).content, /S0\.jsonl/)
  } finally { t.done() }
})
