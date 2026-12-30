import { test } from 'node:test'
import assert from 'node:assert/strict'
import { retro, retroDue } from '../retro.ts'
import { tsvRow } from '../ledgers.ts'
import type { Schedule } from '../cron.ts'

const DAY = 24 * 3600_000, HOUR = 3600_000
const now = Date.parse('2026-11-09T09:00:00Z')
const sched = (id: string, key = 'C1:1.1'): Schedule => ({ id, key, cron: '*/30 * * * *', prompt: 'check', recurring: true, fromOwner: true, created: now - 30 * DAY, lastFired: 0 })
const at = (t: number) => new Date(t).toISOString()
const runs = (id: string, key: string, n: number, from = now) => Array.from({ length: n }, (_, i) => tsvRow([at(from - i * HOUR), id, key])).join('')
const post = (key: string, t: number, by = 'bot') => tsvRow([at(t), key.split(':')[0]!, `${t / 1000}`, by, key])
const base = { placeOf: (k: string) => `#${k}`, runs: '', posted: '', costs: '', now }

test('a schedule that ran often and almost never posted in its thread gets a proposal with the way to cancel it', () => {
  const text = retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 70), posted: post('C1:1.1', now - DAY) }).join('\n')
  assert.match(text, /aa in #C1:1\.1: ran 70 times this week, posted 1 time/)
  assert.match(text, /unschedule aa/)
})

test('runs are counted from the run ledger, not guessed from the cron', () => {
  assert.deepEqual(retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 19) }), [])
})

test('posts count for the schedule\'s own session, private replies included, by the bot or as the owner, within the week', () => {
  const others = Array.from({ length: 30 }, (_, i) => post('C1:9.9', now - i * HOUR)).join('')
  const flagged = retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 40), posted: others + post('C1:1.1', now - 8 * DAY) })
  assert.match(flagged.join('\n'), /posted 0 times/)
  const asOwner = Array.from({ length: 10 }, (_, i) => post('C1:1.1', now - i * HOUR, 'owner')).join('')
  assert.deepEqual(retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 40), posted: asOwner }), [])
  const privately = Array.from({ length: 10 }, (_, i) => tsvRow([at(now - i * HOUR), 'DBOT', '1.1', 'bot', 'C1:1.1'])).join('')
  assert.deepEqual(retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 40), posted: privately }), [])
})

test('a cancelled schedule is not proposed, and runs older than a week do not count', () => {
  assert.deepEqual(retro({ ...base, schedules: [], runs: runs('aa', 'C1:1.1', 70) }), [])
  assert.deepEqual(retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 70, now - 8 * DAY) }), [])
})

test('the threads that cost most this week are listed, three at most', () => {
  const costs = ['a', 'b', 'c', 'd'].map((k, i) => tsvRow([at(now - DAY), k, String(i + 1), '0'])).join('')
  const text = retro({ ...base, schedules: [], costs }).join('\n')
  assert.match(text, /\$4\.00 #d/)
  assert.doesNotMatch(text, /#a\b/)
})

test('with threads as tmux panes, the retro says spend is not tracked instead of listing none', () => {
  const text = retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 70), costTracked: false }).join('\n')
  assert.match(text, /unschedule aa/)
  assert.match(text, /not tracked.*tmux/)
  assert.equal(retro({ ...base, schedules: [], costTracked: false }).length, 0)
})

test('due once a week, from Monday 09:00 on the Mac clock, or later in the week if Monday was missed', () => {
  const monday9 = new Date(2026, 10, 9, 9, 5).getTime()
  assert.equal(retroDue(monday9, undefined), true)
  assert.equal(retroDue(monday9 - 10 * 60_000, undefined), false)
  assert.equal(retroDue(monday9 + 15 * HOUR, monday9), false)
  assert.equal(retroDue(monday9 + 7 * DAY, monday9), true)
  assert.equal(retroDue(monday9 + HOUR, monday9), false)
  assert.equal(retroDue(monday9 + DAY, undefined), true)
  assert.equal(retroDue(monday9 - DAY, undefined), false)
})

test('a clock job a model runs often is listed with its spend and the probe command that converts it, most spent first', () => {
  const lane = (id: string) => `C1:1.1#side-job-${id}`
  const costs = [tsvRow([at(now - DAY), lane('aa'), '3', '3']), tsvRow([at(now - DAY), lane('bb'), '9', '9']), tsvRow([at(now - 9 * DAY), lane('cc'), '50', '50'])].join('')
  const posted = ['aa', 'bb'].flatMap(() => Array.from({ length: 10 }, (_, i) => post('C1:1.1', now - i * HOUR))).join('')
  const jobs = [{ ...sched('aa'), lane: true as const }, { ...sched('bb'), lane: true as const }, { ...sched('cc'), lane: true as const }]
  const text = retro({ ...base, schedules: jobs, runs: runs('aa', 'C1:1.1', 40) + runs('bb', 'C1:1.1', 30) + runs('cc', 'C1:1.1', 40), posted, costs }).join('\n')
  assert.match(text, /Jobs a model polls[\s\S]*bb in #C1:1\.1: a model ran it 30 times this week for \$9\.00[\s\S]*aa in #C1:1\.1: a model ran it 40 times this week for \$3\.00/)
  assert.match(text, /kage schedule tune aa --probe "<command>"/)
  assert.doesNotMatch(text, /cc in/)
})

test('a probe, an event job, a reply watch, a one-shot, a job under 20 runs and a job with no lane of its own are not listed as polls', () => {
  const lane = (id: string) => `C1:1.1#side-job-${id}`
  const ids = ['pr', 'ev', 're', 'on', 'lo']
  const costs = ids.map(id => tsvRow([at(now - DAY), lane(id), '5', '5'])).join('')
  const posted = Array.from({ length: 30 }, (_, i) => post('C1:1.1', now - i * HOUR)).join('')
  const jobs: Schedule[] = [
    { ...sched('pr'), lane: true as const, trigger: { kind: 'probe', probe: { command: 'gh pr list', pins: {} } } as never },
    { ...sched('ev'), lane: true as const, cron: '@event', trigger: { kind: 'hook', tokenHash: 'h' } },
    { ...sched('re'), lane: true as const, cron: '@reply' },
    { ...sched('on'), lane: true as const, recurring: false },
    { ...sched('lo'), lane: true as const },
    sched('th'),
  ]
  const ran = ['pr', 'ev', 're', 'on', 'th'].map(id => runs(id, 'C1:1.1', 40)).join('') + runs('lo', 'C1:1.1', 19)
  const thread = tsvRow([at(now - DAY), 'C1:1.1', '7', '7'])
  assert.doesNotMatch(retro({ ...base, schedules: jobs, runs: ran, posted, costs: costs + thread }).join('\n'), /Jobs a model polls/)
})

test('a post that names its job counts for that job wherever it was posted, and not for another job of the same thread', () => {
  const byJob = Array.from({ length: 30 }, (_, i) => tsvRow([at(now - i * HOUR), 'C1', `9.${i}`, 'bot', `C1:9.${i}`, 'aa'])).join('')
  const sameThread = Array.from({ length: 30 }, (_, i) => tsvRow([at(now - i * HOUR), 'C1', '1.1', 'bot', 'C1:1.1', 'aa'])).join('')
  const ran = runs('aa', 'C1:1.1', 30) + runs('bb', 'C1:1.1', 30)
  assert.deepEqual(retro({ ...base, schedules: [sched('aa')], runs: ran, posted: byJob }), [])
  const both = retro({ ...base, schedules: [sched('aa'), sched('bb')], runs: ran, posted: sameThread }).join('\n')
  assert.match(both, /bb in .*posted 0 times/)
  assert.doesNotMatch(both, /aa in/)
})

test('a schedule that posts in the app is counted, by its chat or by its job', () => {
  const byChat = Array.from({ length: 30 }, (_, i) => post('mac:m1', now - i * HOUR, 'app')).join('')
  assert.deepEqual(retro({ ...base, schedules: [sched('aa', 'mac:m1')], runs: runs('aa', 'mac:m1', 30), posted: byChat }), [])
  const byJob = Array.from({ length: 30 }, (_, i) => tsvRow([at(now - i * HOUR), 'mac', `${i}`, 'app', 'DB:1.1', 'aa'])).join('')
  assert.deepEqual(retro({ ...base, schedules: [sched('aa')], runs: runs('aa', 'C1:1.1', 30), posted: byJob }), [])
})
