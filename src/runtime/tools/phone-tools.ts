import { CALL_GAP } from '../../core/afk.ts'
import type { Task } from '../../core/task.ts'
import type { KageTool, Result, ToolContext } from '../kage-tools.ts'

type Phone = NonNullable<ToolContext['o']['phone']>

const OWNER = 'owner'
const DIALING = 'dialing', CALLED = 'called', FAILED = 'failed:'
const DIAL_OUTCOMES = [DIALING, CALLED, FAILED]

export function phoneTools(c: ToolContext): KageTool[] {
  const { o } = c
  return o.phone && !o.kagelet && !o.dreaming && !o.dreamLessons ? [phone(c, o.phone)] : []
}

const ownersOnly = (turn: Task[], p: Phone) =>
  turn.length > 0 && turn.every(t => !t.agent && (t.fromOwner || (t.job !== undefined && p.ownerJob(t.job))))

function phone(c: ToolContext, p: Phone): KageTool {
  const people = () => [OWNER, ...p.people().map(n => n.toLowerCase())]
  return {
    name: 'phone',
    description: `Ring a person's phone now, for something that cannot wait for Slack (prod down, an alarm a job watches for). Only for the owner's own task or a run of a job the owner made. Each person is rung at most once per ${CALL_GAP / 60_000} minutes. Who: ${people().join(', ')}.`,
    shape: {
      channel: c.s.describe('channel attribute from the task tag'),
      thread_ts: c.s.describe('thread_ts attribute from the task tag'),
      who: c.s.describe(`one of: ${people().join(', ')}`),
      reason: c.s.describe('one line the call opens with: what broke and since when'),
    },
    async run(args) {
      const key = `${String(args.channel)}:${String(args.thread_ts)}`, who = String(args.who ?? '').trim().toLowerCase()
      const reason = String(args.reason ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 300)
      const job = c.job() ?? ''
      const note = (outcome: string) => {
        c.append('phone-calls', [who, key, job, outcome, reason])
        c.o.event?.('tool', `phone ${outcome.split(':')[0]} who=${who}`)
      }
      if (!c.ownerTask.has(key)) { note('refused: no task'); return refusal(`no task came from ${key}`) }
      if (!ownersOnly(c.o.turn?.() ?? [], p)) { note('refused: not the owner'); return refusal("only the owner's own task, or a run of a job the owner made, may phone") }
      if (!people().includes(who)) { note('refused: not listed'); return refusal(`${who || 'nobody'} is not listed. Who: ${people().join(', ')}`) }
      const since = new Date(Date.now() - CALL_GAP).toISOString()
      const last = c.ledger('phone-calls', since).split('\n').map(l => l.split('\t')).findLast(r => r[1] === who && DIAL_OUTCOMES.some(o => r[4]?.startsWith(o)))
      if (last && !last[4]?.startsWith(FAILED)) { note('refused: called recently'); return refusal(`already phoned ${who} at ${last[0]}. Post in the thread instead.`) }
      note(DIALING)
      const failed = await p.dial(who, reason)
      note(failed ? `${FAILED} ${failed}` : CALLED)
      return failed ? { isError: true, text: `the call to ${who} did not go out: ${failed}` } : { text: `phoning ${who} now` }
    },
  }
}

const refusal = (why: string): Result => ({ isError: true, text: `refused: ${why}` })
