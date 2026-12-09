import { z } from 'zod'
import type { DreamSend } from '../../core/dream.ts'
import type { KageTool, ToolContext } from '../kage-tools.ts'

export function dreamTools(c: ToolContext): KageTool[] {
  const apply = c.o.dreamLessons
  if (!apply) return []
  return [{
    name: 'dream_lessons',
    description: 'Send tonight\'s lessons, all in one call. The hub keeps a lesson only when two or more of tonight\'s threads show it with exact quotes and its confidence is high enough, writes the kept ones into your memory, and logs every drop with its reason in the dream ledger.',
    shape: {
      lessons: z.array(z.object({
        kind: z.enum(['new', 'outdated']),
        file: z.string().describe('a plain note name such as merge-style.md'),
        text: z.string().describe('the lesson and its why, or why the note is now wrong'),
        evidence: z.array(z.object({ key: z.string().describe('a thread key from the task'), quote: z.string().describe('exact words from that thread') })),
        confidence: z.number().min(0).max(1),
        flag: z.string().optional().describe('the id of the open knowledge flag this lesson answers'),
      })),
      dismiss: z.array(z.object({ flag: z.string(), reason: z.string() })).optional().describe('open knowledge flags that do not hold, each with the reason'),
      promises: z.array(z.object({
        key: z.string().describe('the thread key where the owner said it'),
        quote: z.string().describe("the owner's exact words that make the promise"),
        what: z.string().describe('what the owner will do, as one short line'),
        due: z.string().describe('the day it is due, YYYY-MM-DD'),
      })).optional().describe('things the owner said they would do later, each from their own words'),
      replies: z.array(z.object({
        key: z.string().describe('the thread key where the owner answered'),
        asked: z.string().describe('the kind of question a teammate asked, as one short line with no names'),
        quote: z.string().describe("the owner's exact words in their answer"),
      })).optional().describe("how the owner answered a teammate's question, each from their own words"),
    },
    async run(args) {
      return { text: apply(args as DreamSend) }
    },
  }]
}
