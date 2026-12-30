import { z } from 'zod'
import type { KageTool, ToolContext } from '../kage-tools.ts'

type Jobs = NonNullable<ToolContext['o']['schedules']>

export function approveScriptTool(c: ToolContext, scripts: NonNullable<Jobs['scripts']>): KageTool {
  const { s } = c
  return {
    name: 'approve_script',
    description: 'Let a job run again after the script behind it was edited. Two callers only: the job\'s own run that Kage woke to read the script, and the owner\'s own task that answers the question about it ("let it run"). When the owner says to keep it off, unschedule the job instead.',
    shape: {
      id: s.describe('the job id'), channel: s.describe('channel attribute from the task tag'), thread_ts: s.describe('thread_ts attribute from the task tag'),
      verdict: z.enum(['same', 'ask']).describe('same: the script only reads and still does what the job asks, or the owner said yes. ask: it changes data, sends, spends, changes access, or you are not sure'),
      what: s.describe('one plain sentence: what the script does now, with no path or code'),
    },
    async run(args: Record<string, unknown>) {
      const { id, verdict, what } = args as { id: string; verdict: string; what: string }
      const ownRun = c.jobRun() && c.job() === id
      if (!ownRun && (c.jobRun() || !c.ownerActs(args) || c.o.turn?.().some(t => t.scheduled || t.job !== undefined || t.need))) return { isError: true, text: 'refused: only that job\'s own run or the owner\'s own task may approve its script' }
      if (ownRun && verdict !== 'same') {
        const no = scripts.ask(id, what)
        return no ? { isError: true, text: no } : { text: 'Kage asks the owner. End with no post.' }
      }
      if (verdict !== 'same') return { isError: true, text: 'not approved: call it with verdict "same" once the owner says yes' }
      const no = scripts.approve(id, { by: ownRun ? 'kage' : 'owner', what })
      return no ? { isError: true, text: no } : { text: `Job ${id} runs again.${ownRun ? ' End with no post.' : ''}` }
    },
  }
}
