import { oneLine } from '../../core/text.ts'
import { ownerWords } from '../../core/trust.ts'
import { isWaGroup } from '../../core/whatsapp-people.ts'
import type { KageTool, ToolContext } from '../kage-tools.ts'
import { askedIn, cardForPhone, outgoingRefusal } from './slack-people.ts'

type WhatsAppArgs = { channel: string; thread_ts: string; to: string; text: string; carry_on?: string }

const MAX_NEAR = 8

const wordsIn = (c: ToolContext, a: WhatsAppArgs) => c.ownerAsks()
  .filter(t => t.meta.channel === a.channel && t.meta.thread_ts === a.thread_ts)
  .map(t => ownerWords(t.content) ?? '').join('\n').trim()

export function whatsappTools(c: ToolContext): KageTool[] {
  const { s, Title } = c, desk = c.o.whatsapp
  if (!desk || c.name || c.o.dreaming) return []
  return [{
    name: 'whatsapp_send',
    description: `Send a WhatsApp message for the owner to a person or group they name, from the owner's own number with ${Title}'s footer. Only when the owner's own task names who gets it. When several chats fit the name it sends nothing and lists them. To answer in the task's own WhatsApp chat use reply.`,
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      to: s.describe('who the owner named: a saved contact or group name, a phone number with its country code (+...), or a chat id this tool listed'),
      text: s.describe('the message in the owner\'s voice, short plain text with no markdown. The tool adds the footer, so do not sign it'),
      carry_on: s.optional().describe('only when the owner wants the conversation handled too: one or two lines on what they want from it and what may be said. Their stand-in then answers there for an hour, or until the owner types there. Not for a group'),
    },
    async run(args) {
      const a = args as WhatsAppArgs
      if (!c.ownerActs(a) || !askedIn(c, a)) return { isError: true, text: "refused: only the owner's own task may send a WhatsApp message for them" }
      const no = a.text.trim() ? outgoingRefusal(c, a) : 'refused: the text is empty'
      if (no) return { isError: true, text: no }
      const found = await desk.find(a.to)
      if (found.kind === 'none') return { isError: true, text: `not sent: ${found.why}` }
      if (found.kind === 'unsure') return { isError: true, text: `not sent: no single saved chat fits "${a.to}". Ask the owner which one they mean, then pass its id as to: ${found.near.slice(0, MAX_NEAR).map(n => `"${oneLine(n.name).slice(0, 60)}" (${n.chat})`).join(', ')}` }
      const { chat, name } = found.chat
      if (a.carry_on && isWaGroup(chat)) return { isError: true, text: 'not sent: a WhatsApp group is never carried on. Send without carry_on' }
      const held = a.channel === 'whatsapp' && await cardForPhone(c, 'whatsapp_send', `WhatsApp ${name} (${chat})${a.carry_on ? ` and carry on there for an hour (${a.carry_on})` : ''}: ${a.text}`, { to: chat, text: a.text, carry_on: a.carry_on })
      if (held) return held
      const said = await desk.send({ chat, text: a.text, asked: a.channel === 'whatsapp' ? `The owner read and approved this exact message: ${a.text}` : wordsIn(c, a), ...a.carry_on && { carryOn: a.carry_on } })
      if (said.kind === 'held') return { isError: true, text: 'not sent: the check before sending held it, and the owner was told why in private' }
      return { text: `sent to ${name} on WhatsApp${said.carriesOn ? '. The stand-in answers there for an hour, or until the owner types there' : ''}` }
    },
  }]
}
