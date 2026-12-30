import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Task } from '../../core/task.ts'
import { asCounted, markReached, mayRerun, rerunNote } from '../../core/rerun.ts'
import { openStore, type Store } from '../../runtime/store.ts'
import { openTurns } from '../../runtime/open-turns.ts'
import { limitPause, sourceOf } from '../../runtime/limit-pause.ts'
import { lostMessages, lostRuns } from '../../runtime/lost-runs.ts'
import { turnEnds } from '../turn-ends.ts'
import { recover, sessionHandoff } from '../handoff.ts'

const SEED = 20261227, RUNS = 400, STEPS = 18, TASKS = 3
const HOUR = 3600_000
type Kind = 'slack' | 'app' | 'job'
type Run = { id: number; key: string; task: Task; state: 'queued' | 'sent' }
type Item = { kind: Kind; handed: boolean; reached: number; tool: boolean; done: boolean; counted: WeakSet<Task> }

function random(seed: number) {
  let a = seed
  return (n: number) => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return (((t ^ (t >>> 14)) >>> 0) % n)
  }
}

const keyOf = (kind: Kind, id: number) => (kind === 'app' ? `mac:m${id}` : `C0T${id}:1.000`)
function build(kind: Kind, id: number): Task {
  const meta = { channel: kind === 'app' ? 'mac' : `C0T${id}`, thread_ts: kind === 'app' ? `m${id}` : '1.000', place: `#T${id}#`, permalink: '' }
  const origin = { channel: meta.channel, ts: kind === 'slack' ? `${id}.000` : '' }
  if (kind === 'job') return { type: 'task', content: `Scheduled run of job j${id}`, fromOwner: true, scheduled: true, job: `j${id}`, meta, origin }
  return { type: 'task', content: kind === 'app' ? `From the owner, typed in the Kage app: T${id}` : `Task from Sam: T${id}`, fromOwner: kind === 'app', meta, origin }
}
const idOf = (t: Task) => Number(/#T(\d+)#/.exec(t.meta.place)![1])

type State = { store: Store; items: Item[]; told: Set<number>; pick: (n: number) => number; runs: Run[] }

function endsFor({ told }: State) {
  const tell = (t: Task) => { told.add(idOf(t)) }
  const named = (text: string) => { for (const m of text.matchAll(/#T(\d+)#|job j(\d+)/g)) told.add(Number(m[1] ?? m[2])) }
  const ends = turnEnds({ hide: (s: string) => s, over: () => {}, where: t => t.meta.place, note: tell, say: tell, tellOwner: named, mayStop: () => false, handed: () => {}, jobRan: (job, ok) => { if (!ok) told.add(Number(job.slice(1))) }, wake: () => {}, posted: () => '', marks: { seen: () => {}, cut: () => {}, stopped: () => {} } })
  return { ends, tell }
}

function wire(state: State) {
  const { store, items, pick, runs } = state, { ends, tell } = endsFor(state)
  const turns = openTurns(store), lost = lostMessages({ store, say: () => {}, soon: () => {} })
  const replay = async (source: string, payload: string) => {
    const id = Number(payload)
    handoff.toSession(keyOf('slack', id), build('slack', id))
    limits.handled(source)
  }
  const limits = limitPause({
    store, notice: () => {}, end: () => [], scheduled: () => true, log: () => {}, tellOwner: () => {},
    replay: r => replay(r.source, r.payload), settle: (tasks, done) => { if (!done) turns.closed(tasks); retries.settled(tasks) },
    redeliver: (key, t) => { handoff.toSession(key, t) }, handed: t => handoff.handed(t), stop: (t, why) => { ends.cut([t], why); tell(t) },
  })
  const handoff = sessionHandoff({
    closedTo: () => false, busy: () => false, limits, noteTrust: () => {}, rotate: (_, t) => t, tracked: () => true, turns, started: () => {}, removeJob: () => {},
    dispatch: (key, t) => {
      const run: Run = { id: idOf(t), key, task: t, state: pick(5) ? 'sent' : 'queued' }
      if (items[run.id]!.tool) assert.match(t.content, /cut off by/, `T${run.id} ran again after a tool with no note`)
      runs.push(run)
      if (run.state === 'sent') handoff.sent(key, t)
      return run.state
    },
  })
  const retries = lostRuns({ store, scheduled: () => true, redeliver: (key, t) => handoff.toSession(key, t), gone: tell, log: () => {}, note: () => rerunNote('offline', []) })
  return { turns, lost, ends, limits, handoff, retries, replay }
}

function moves({ items, runs }: State, h: ReturnType<typeof wire>) {
  const { turns, ends, limits, handoff, retries } = h
  const drop = (run: Run) => { runs.splice(runs.indexOf(run), 1) }
  const reach = (run: Run, how: 'claude' | 'tools') => {
    const item = items[run.id]!
    turns.reached(markReached([{ task: run.task }], how))
    if (!item.counted.has(run.task)) { item.counted.add(run.task); item.reached++ }
    if (how === 'tools') item.tool = true
    assert.ok(item.reached <= 2, `T${run.id} reached Claude ${item.reached} times`)
  }
  const fail = (run: Run) => { turns.closed([run.task]); retries.settled([run.task]); ends.cut([run.task], 'failed') }
  return {
    send(run: Run) { run.state = 'sent'; handoff.sent(run.key, run.task) },
    start: (run: Run) => reach(run, 'claude'),
    tool: (run: Run) => reach(run, 'tools'),
    limit(run: Run) { drop(run); limits.turn(run.key, [run.task], { kind: 'rate_limit', until: Date.now() + HOUR }, Date.now()) },
    offline(run: Run) {
      drop(run)
      if (!mayRerun(run.task)) return fail(run)
      retries.add(run.key, [run.task], Date.now())
      turns.closed([run.task])
    },
    death(run: Run) {
      if (!run.task.reached) return
      drop(run)
      if (mayRerun(run.task)) handoff.handBack(run.key, [asCounted(run.task, rerunNote('exit', []))])
      else fail(run)
    },
    finish(run: Run) {
      drop(run)
      items[run.id]!.done = true
      turns.closed([run.task])
      ends.ended([run.task])
      retries.settled([run.task])
      limits.turn(run.key, [run.task], undefined, Date.now(), true)
    },
  }
}

const settle = () => new Promise(r => setImmediate(r))

function world(shared: Omit<State, 'runs'>) {
  const state: State = { ...shared, runs: [] }, h = wire(state), { store, items } = state, { turns, lost, ends, limits, handoff, retries, replay } = h
  return {
    runs: state.runs, ops: moves(state, h),
    hand(id: number) {
      const item = items[id]!
      item.handed = true
      handoff.toSession(keyOf(item.kind, id), build(item.kind, id))
      if (item.kind === 'slack') limits.handled(`slack:C0T${id}:${id}.000`)
    },
    async wake() {
      await limits.tick(Date.now() + 2 * HOUR)
      retries.tick(Date.now() + 2 * HOUR)
      await settle()
    },
    async boot() {
      limits.restore()
      recover({ started: Infinity, store, turns, limits, retries, ends, lost, replayOf: () => replay, send: handoff.toSession, known: () => true, now: Date.now(), note: () => '' })
      await settle()
    },
  }
}

function owners(store: Store, id: number) {
  const mine = (t: Task) => idOf(t) === id
  const source = `slack:C0T${id}:${id}.000`
  const open = openTurns(store).left().filter(r => mine(r.task)).length
  const held = store.held().filter(r => r.source === source).length
  const owed = ((store.load('limit-owed') as { runs: [string, { task: Task }][] } | undefined)?.runs ?? []).filter(([, r]) => mine(r.task) || sourceOf(r.task) === source).length
  const retry = Object.values((store.load('lost-runs') ?? {}) as Record<string, { task: Task; at?: number }>).filter(r => r.at !== undefined && mine(r.task)).length
  return { open, held, owed, retry }
}
const unread = (store: Store, id: number) => !!store.raw(`slack:C0T${id}:${id}.000`)
const lostSaid = (store: Store, id: number) => ((store.load('lost-messages') ?? []) as { line: string }[]).some(l => l.line.includes(`C0T${id}>`))

function check(store: Store, items: Item[], told: Set<number>, when: string) {
  items.forEach((item, id) => {
    if (!item.handed || item.done || told.has(id) || lostSaid(store, id)) return
    const o = owners(store, id), count = o.open + o.held + o.owed + o.retry
    assert.ok(count === 1 || (count === 0 && unread(store, id)), `${when}: T${id} (${item.kind}) is not finished or told, and its owners are ${JSON.stringify(o)}`)
  })
}

function finishAll({ runs, ops }: ReturnType<typeof world>) {
  for (const run of [...runs]) {
    if (run.state === 'queued') ops.send(run)
    ops.finish(run)
  }
}

async function play(seed: number) {
  const pick = random(seed), store = openStore(':memory:'), told = new Set<number>(), trace: string[] = []
  const items: Item[] = Array.from({ length: TASKS }, () => ({ kind: (['slack', 'app', 'job'] as const)[pick(3)]!, handed: false, reached: 0, tool: false, done: false, counted: new WeakSet<Task>() }))
  let live = world({ store, items, told, pick })
  const restart = async () => { live = world({ store, items, told, pick }); await live.boot() }
  const save = (id: number) => {
    const item = items[id]!
    if (item.kind === 'slack' && !unread(store, id)) store.take(`slack:C0T${id}:${id}.000`, 'slack', String(id), Date.now())
    item.handed = true
  }
  async function step() {
    const fresh = items.findIndex(i => !i.handed), choice = pick(12)
    if (choice === 0 && fresh >= 0 && items[fresh]!.kind === 'slack') { trace.push(`save T${fresh}`); return save(fresh) }
    if (choice <= 2 && fresh >= 0) { trace.push(`hand T${fresh} ${items[fresh]!.kind}`); save(fresh); return live.hand(fresh) }
    if (choice === 3) { trace.push('restart'); return restart() }
    if (choice === 4) { trace.push('wake'); return live.wake() }
    const run = live.runs[pick(live.runs.length || 1)]
    if (!run) return
    if (run.state === 'queued') { trace.push(`send T${run.id}`); return live.ops.send(run) }
    const op = (['start', 'tool', 'tool', 'limit', 'offline', 'death', 'finish'] as const)[pick(7)]!
    trace.push(`${op} T${run.id}`)
    live.ops[op](run)
  }
  try {
    for (let n = 0; n < STEPS; n++) { await step(); check(store, items, told, `after step ${n}`) }
    for (let n = 0; n < 12; n++) {
      await restart()
      await live.wake()
      finishAll(live)
      check(store, items, told, `at the end, pass ${n}`)
    }
    items.forEach((item, id) => { if (item.handed) assert.ok(item.done || told.has(id) || lostSaid(store, id), `T${id} (${item.kind}) was neither finished nor told: ${JSON.stringify(owners(store, id))}`) })
  } catch (e) {
    throw new Error(`seed ${seed}: ${(e as Error).message}\n${trace.join(', ')}`)
  }
}

test('any order of saves, runs, cuts and restarts: at most two runs that reach Claude, one owner or an answer for every task, and a note after a tool', async () => {
  for (let n = 0; n < RUNS; n++) await play(SEED + n)
})
