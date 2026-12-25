import { z } from 'zod'
import { FACTS, type FactKey } from '../../core/owner-profile.ts'
import type { KageTool, ToolContext } from '../kage-tools.ts'

export function profileTools(c: ToolContext): KageTool[] {
  const { o, s, ownerActs } = c
  if (!o.profile || c.name) return []
  const profile = o.profile
  const dreaming = !!(o.dreaming || o.dreamLessons)
  return [{
    name: 'owner_profile',
    description: `Save or forget one fact about the owner in Kage's owner profile: ${Object.keys(FACTS).join(', ')}. Save a fact when the owner states it or their work shows it, so nobody asks again. words is the spelling of names of people, products, projects and machines the owner says, separated by commas: a set adds to the list, so send only new ones, each 40 characters at most. Voice calls use it to read a misheard name. source is asked when the owner said it, learned when you inferred it from their work. The owner's own task, or the nightly dream (always learned).`,
    shape: {
      channel: s.optional().describe('channel attribute from the task tag'),
      thread_ts: s.optional().describe('thread_ts attribute from the task tag'),
      action: z.enum(['set', 'forget']),
      key: z.enum(Object.keys(FACTS) as [FactKey, ...FactKey[]]),
      value: s.optional().describe('the fact, for set'),
      source: z.enum(['asked', 'learned']).optional(),
    },
    async run(a) {
      if (!dreaming && !ownerActs(a)) return { isError: true, text: "refused: only the owner's own task, or the dream, changes the owner profile" }
      const key = a.key as FactKey
      if (dreaming && key === 'phone') return { isError: true, text: 'refused: the dream never writes the phone number' }
      if (a.action === 'forget') { profile.forget(key); return { text: `Forgot ${FACTS[key]}.` } }
      if (typeof a.value !== 'string' || !a.value.trim()) return { isError: true, text: 'value is needed to set a fact' }
      profile.set(key, a.value, dreaming ? 'learned' : a.source === 'learned' ? 'learned' : 'asked')
      o.event?.('tool', `owner_profile set ${key}`)
      return { text: `Saved ${FACTS[key]}.` }
    },
  }]
}
