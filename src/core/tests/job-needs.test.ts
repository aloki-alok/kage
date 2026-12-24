import { test } from 'node:test'
import assert from 'node:assert/strict'
import { liveTools, needsChanges, neverRunsRefusal, twinLacks } from '../job-needs.ts'
import { EVENT, type Schedule } from '../cron.ts'

const server = (name: string, status: string, tools: string[] = []) => ({ name, status, tools: tools.map(t => ({ name: t })) })
const DIAL = 'mcp__claude_ai_Dialer__place_call'

test('the live tools are each connected server tool, named as a session sees it', () => {
  const { tools } = liveTools([server('claude.ai Dialer', 'connected', ['place_call']), server('claude.ai Gmail', 'needs-auth'), server('claude.ai  Slack (beta)', 'connected', ['post.message']), server('my crm', 'connected', ['read deals'])])
  assert.deepEqual([...tools], [DIAL, 'mcp__claude_ai_Slack_beta__post_message', 'mcp__my_crm__read_deals'])
})

test("a tool on a server still connecting keeps its last state; other servers' tools still count", () => {
  const live = liveTools([server('claude.ai Dialer', 'pending'), server('claude.ai Gmail', 'connected', ['search'])])
  assert.deepEqual(needsChanges([job()], live), [])
  assert.deepEqual(needsChanges([job([DIAL])], live), [])
  const [c] = needsChanges([{ ...job(), needs: [DIAL, 'mcp__claude_ai_Gmail__send'] }], live)
  assert.deepEqual(c!.missing, ['mcp__claude_ai_Gmail__send'])
})

const live = (tools: string[]) => ({ tools: new Set(tools), pending: [] })
const job = (missing?: string[]) => ({ id: 'a1b2', place: '#alerts', needs: [DIAL], ...missing && { missing } })

test('a job whose tools are all present changes nothing', () => {
  assert.deepEqual(needsChanges([job()], live([DIAL])), [])
})

test('the first miss tells the owner once, with the job and the missing tool', () => {
  const [c] = needsChanges([job()], live([]))
  assert.deepEqual(c!.missing, [DIAL])
  assert.match(c!.dm!, /a1b2 in #alerts/)
  assert.match(c!.dm!, /mcp__claude_ai_Dialer__place_call/)
  assert.doesNotMatch(c!.dm!, /runs no turn/, "an owner run's miss may be a passing connector failure, so it keeps running")
  assert.deepEqual(needsChanges([job([DIAL])], live([])), [], 'a second look while still missing says nothing')
})

test("a teammate-trust job with none of its tools is told it runs no turn; one that keeps a tool is not", () => {
  const [c] = needsChanges([{ ...job(), runs: 'teammate' }], live([DIAL]))
  assert.match(c!.dm!, /runs no turn/)
  const [d] = needsChanges([{ ...job(), runs: 'teammate', needs: [DIAL, 'mcp__kage__reply'] }], live([]))
  assert.match(d!.dm!, /runs no turn/, 'its own tools do not count as a need it still has')
  const [e] = needsChanges([{ ...job(), needs: [DIAL, 'mcp__claude_ai_Slack__read'] }], live(['mcp__claude_ai_Slack__read']))
  assert.doesNotMatch(e!.dm!, /runs no turn/)
})

test('the tool coming back clears silently, with no DM', () => {
  const [c] = needsChanges([job([DIAL])], live([DIAL]))
  assert.deepEqual(c, { id: 'a1b2', missing: [] })
})

test('a tool that flaps back within the cooldown does not warn again, and warns after it', () => {
  const now = 100 * 3600_000
  const recent = needsChanges([{ ...job(), notedAt: now - 1000 }], live([]), now)[0]!
  assert.deepEqual(recent.missing, [DIAL])
  assert.equal(recent.dm, undefined)
  const later = needsChanges([{ ...job(), notedAt: now - 1000 }], live([]), now + 7 * 3600_000)[0]!
  assert.match(later.dm!, /a1b2 in #alerts/)
  assert.equal(later.notedAt, now + 7 * 3600_000)
})

test('a job with no needs is never checked', () => {
  assert.deepEqual(needsChanges([{ id: 'x', place: '#a', needs: [] }], live([])), [])
})

test("a job saved missing only Kage's own tools is cleared with no DM; a real tool still counts", () => {
  const own = 'mcp__kage__browser_click'
  assert.deepEqual(needsChanges([{ ...job([own]), needs: [DIAL, own] }], live([DIAL])), [{ id: 'a1b2', missing: [] }])
  const [c] = needsChanges([{ ...job([own]), needs: [DIAL, own] }], live([]))
  assert.deepEqual(c!.missing, [DIAL])
  assert.match(c!.dm!, /needs mcp__claude_ai_Dialer__place_call, and/)
})

test("Kage's own tools on the tmux route are never watched either", () => {
  assert.deepEqual(needsChanges([{ ...job(), needs: [DIAL, 'mcp__plugin_kage_kage__reply'] }], live([DIAL])), [])
})

test("a job whose runs get a teammate's trust misses every owner tool, even when the owner's sessions have it", () => {
  const slackRead = 'mcp__kage__slack_read', reply = 'mcp__kage__reply'
  const [c] = needsChanges([{ ...job(), runs: 'teammate' as const, needs: [DIAL, slackRead, reply] }], live([DIAL]))
  assert.deepEqual(c!.missing, [DIAL, slackRead])
  assert.match(c!.dm!, /a1b2 in #alerts/)
  assert.match(c!.dm!, /teammate's trust/)
  assert.match(c!.dm!, /set the job up again from your own DM/)
  assert.deepEqual(needsChanges([{ ...job([DIAL, slackRead]), toldNeverRuns: true, runs: 'teammate' as const, needs: [DIAL, slackRead, reply] }], live([DIAL])), [], 'a second look after the owner was told says nothing')
})

test("a wake's DM says to make it a clock job, because setting it up again keeps the teammate's trust", () => {
  const [c] = needsChanges([{ ...job(), runs: 'wake' }], live([DIAL]))
  assert.deepEqual(c!.missing, [DIAL])
  assert.match(c!.dm!, /teammate's trust/)
  assert.match(c!.dm!, /clock job/)
  assert.doesNotMatch(c!.dm!, /set the job up again/)
})

test("a teammate's job is still missing an owner tool while that server connects", () => {
  const [c] = needsChanges([{ ...job(), runs: 'teammate' }], { tools: new Set(), pending: ['mcp__claude_ai_Dialer__'] })
  assert.deepEqual(c!.missing, [DIAL])
})

test("a twin woken by events lacks each of the old job's tools a teammate's trust never loads; a clock twin or a Kage-only need lacks none (#641)", () => {
  const job = (o: Partial<Schedule>): Schedule => ({ id: 'j', key: 'C1:5.5', cron: '*/10 * * * *', prompt: 'p', recurring: true, fromOwner: true, created: 0, lastFired: 0, ...o })
  const old = job({ needs: ['mcp__pager__call', 'mcp__kage__reply'] })
  const owner = { ownerThread: true, probesOn: true }
  assert.deepEqual(twinLacks(old, job({ cron: EVENT, trigger: { kind: 'channel', channel: 'C9', bots: false } }), owner), ['mcp__pager__call'])
  assert.deepEqual(twinLacks(old, job({ trigger: { kind: 'probe', probe: { command: 'x' } } as Schedule['trigger'] }), owner), ['mcp__pager__call'])
  assert.deepEqual(twinLacks(old, job({ trigger: { kind: 'probe', probe: { command: 'x' } } as Schedule['trigger'] }), { ...owner, probesOn: false }), [])
  assert.deepEqual(twinLacks(old, job({}), owner), [])
  assert.deepEqual(twinLacks(job({ needs: ['mcp__kage__reply'] }), job({ cron: EVENT }), owner), [])
  assert.deepEqual(twinLacks(old, job({ cron: EVENT }), { ...owner, ownerThread: false }), [])
})

test('a job that can never run is told once, with the command that removes it, even when the miss was saved long ago', () => {
  const dead = { ...job([DIAL]), runs: 'teammate' as const, notedAt: 1000 }
  const [c] = needsChanges([dead], live([DIAL]), 2000)
  assert.match(c!.dm!, /a1b2 in #alerts/)
  assert.match(c!.dm!, /runs no turn and never will/)
  assert.match(c!.dm!, /`kage schedule rm a1b2`/)
  assert.equal(c!.toldNeverRuns, true)
  assert.deepEqual(needsChanges([{ ...dead, toldNeverRuns: true }], live([DIAL]), 9e9), [])
  const [more] = needsChanges([{ ...dead, toldNeverRuns: true, needs: [DIAL, 'mcp__x__y'] }], live([DIAL]), 9e9)
  assert.equal(more!.dm, undefined, 'one more missing tool is the same dead job')
})

test('a told job that runs as the owner again forgets it was told', () => {
  const [c] = needsChanges([{ ...job([DIAL]), toldNeverRuns: true }], live([DIAL]))
  assert.deepEqual(c, { id: 'a1b2', missing: [] })
})

const CRM = 'mcp__crm__read'
const teammate = (needs: string[]) => ({ ...job(), runs: 'teammate' as const, needs })

test("a teammate-trust job whose tool the owner shares is not dead: it has the tool when its server is up", () => {
  assert.deepEqual(needsChanges([teammate([CRM])], live([CRM]), 0, ['mcp__crm__']), [])
  const [down] = needsChanges([teammate([CRM])], live([]), 9e9, ['mcp__crm__'])
  assert.equal(down!.toldNeverRuns, undefined)
  assert.doesNotMatch(down!.dm!, /never|schedule rm/)
})

test('a dead job whose tools could be shared names that fix and never says to remove it', () => {
  const [c] = needsChanges([teammate([CRM])], live([CRM]))
  assert.match(c!.dm!, /add mcp__crm__read to sharedTools/)
  assert.doesNotMatch(c!.dm!, /schedule rm/)
})

test('a claude.ai tool listed in sharedTools still cannot be shared', () => {
  const [c] = needsChanges([teammate([DIAL])], live([DIAL]), 0, ['mcp__claude_ai_Dialer__'])
  assert.match(c!.dm!, /kage schedule rm a1b2/)
  assert.doesNotMatch(c!.dm!, /sharedTools/)
})

test('a job with one shared and one private need runs, and is told only the step it cannot do', () => {
  const [c] = needsChanges([teammate([DIAL, CRM])], live([DIAL, CRM]), 9e9, ['mcp__crm__'])
  assert.deepEqual(c!.missing, [DIAL])
  assert.equal(c!.toldNeverRuns, undefined)
  assert.match(c!.dm!, /cannot do that step/)
  assert.doesNotMatch(c!.dm!, /mcp__crm__read|never|schedule rm/)
})

test('only a job that could never run is refused: a shared tool keeps it alive', () => {
  const made = (needs: string[]): Schedule => ({ id: 'j', key: 'C1:5.5', cron: '*/10 * * * *', prompt: 'p', recurring: true, fromOwner: false, created: 0, lastFired: 0, needs })
  const trust = { ownerThread: false, probesOn: true, shared: ['mcp__crm__'] }
  assert.equal(neverRunsRefusal(made([CRM]), trust), undefined)
  assert.equal(neverRunsRefusal(made([CRM, DIAL]), trust), undefined)
  assert.match(neverRunsRefusal(made([DIAL]), trust)!, /would never run/)
  assert.match(neverRunsRefusal(made([CRM]), { ...trust, shared: [] })!, /sharedTools/)
})

test('a tool that posts as the owner is never offered for sharing, because the gate refuses it anyway', () => {
  const never = neverRunsRefusal({ id: 'j', key: 'C1:1', cron: '0 9 * * *', prompt: 'p', recurring: true, fromOwner: false, created: 0, lastFired: 0, needs: ['mcp__slack__slack_send_message'] }, { ownerThread: false, probesOn: true, shared: [] })
  assert.match(never!, /would never run/)
  assert.doesNotMatch(never!, /sharedTools/)
})
