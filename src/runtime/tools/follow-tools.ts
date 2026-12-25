import { z } from 'zod'
import { MAX_TAKEN } from '../../core/follow.ts'
import type { KageTool, ToolContext } from '../kage-tools.ts'
import { noThreadAt } from '../slack-read-tools.ts'
import { askedIn, cardForPhone } from './slack-people.ts'

type FollowArgs = { channel: string; thread_ts: string; to: string; to_thread_ts?: string; brief?: string; minutes?: number; stop?: boolean }

export const followTools = (c: ToolContext): KageTool[] => [...threadTool(c), ...chatTool(c)]

function chatTool(c: ToolContext): KageTool[] {
  const { s } = c, desk = c.o.waChat
  if (!desk || c.name || c.o.dreaming) return []
  return [{
    name: 'take_over_chat',
    description: 'Answer new messages in the WhatsApp chat this task came from, as the owner, for an hour. Only when the owner\'s own message there hands that chat to you: it asks you to look after the conversation, not only to send, check or do one thing. When you are not sure, do not call it. It ends when the owner types there, after the hour, or with stop=true. The hub tells the owner that it started and how to stop it, so do not tell them again.',
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      stop: z.boolean().optional().describe('true ends it: the owner says to stop'),
    },
    async run(args) {
      const a = args as { channel: string; thread_ts: string; stop?: boolean }
      if (a.channel !== 'whatsapp' || !c.ownerActs(a) || !askedIn(c, a)) return { isError: true, text: "refused: only the owner's own task in that WhatsApp chat may hand it over" }
      return a.stop ? desk.stop() : desk.takeOver()
    },
  }]
}

function threadTool(c: ToolContext): KageTool[] {
  const { s, Title } = c, desk = c.o.follow
  if (!desk || c.name || c.o.dreaming) return []
  return [{
    name: 'follow_thread',
    description: `Carry on a conversation for the owner in one Slack thread, DM or group DM: ${Title} hears each new message there with no tag and answers from the owner's account, with ${Title}'s footer. Only when the owner's own task names the place and asks for it. Post the first message yourself with post_as_owner or message_people, then call this with the channel and ts they return. It ends at the time you give, after ${MAX_TAKEN} messages, when the owner types there, or with stop=true.`,
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      to: s.describe('the id of the conversation: a channel (C...), a group DM (C... or G...) or a DM (D...)'),
      to_thread_ts: s.optional().describe('ts of the first message of the thread to carry on. Required in a channel. Without it, a whole DM or group DM is carried on'),
      brief: s.optional().describe('required to start: one or two lines on what the owner wants from this conversation and what Kage may say or agree to, from their own words. Each answer is checked against it'),
      minutes: z.number().optional().describe('how long to carry on, when the owner says. 24 hours without it, at most 7 days'),
      stop: z.boolean().optional().describe('true ends it'),
    },
    async run(args) {
      const a = args as FollowArgs
      if (!c.ownerActs(a) || !askedIn(c, a)) return { isError: true, text: "refused: only the owner's own task may have a conversation carried on for them" }
      if (!/^[CGD][A-Z0-9]+$/.test(a.to)) return { isError: true, text: 'refused: name the conversation by its id (C..., G... or D...), not a person. message_people returns the id of a group DM' }
      const place = { channel: a.to, ...a.to_thread_ts && { thread: a.to_thread_ts } }
      if (a.stop) return desk.stop(place)
      const missing = a.to_thread_ts && await noThreadAt(c.user, a.to, a.to_thread_ts)
      if (missing) return { isError: true, text: `refused: ${missing}` }
      const held = a.channel === 'whatsapp' && await cardForPhone(c, 'follow_thread', `carry on the conversation in ${a.to}${a.to_thread_ts ? `, thread ${a.to_thread_ts}` : ''} as you: ${a.brief ?? ''}`, { to: a.to, to_thread_ts: a.to_thread_ts, brief: a.brief, minutes: a.minutes })
      if (held) return held
      const said = await desk.set({ ...place, brief: a.brief ?? '', ...a.minutes !== undefined && { minutes: a.minutes } })
      const here = a.to === a.channel && a.to_thread_ts === a.thread_ts
      return said.isError || !here ? said : { text: `${said.text} This is your task's own thread, so tell the owner with reply private=true and post nothing about it here.` }
    },
  }]
}
