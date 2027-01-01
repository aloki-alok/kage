import { z } from 'zod'
import { foreignAgentRefusal } from '../../core/agents.ts'
import { starterOf } from '../../core/coding-agents.ts'
import { layoutRefusal, ownerPost, safeReply, secretRefusal, type Signer } from '../../core/outbound.ts'
import type { KageTool, Result, SentForPeople, ToolContext } from '../kage-tools.ts'
import { noThreadAt } from '../slack-read-tools.ts'

export const NOT_MEMBER = ['not_in_channel', 'channel_not_found']

type PeopleArgs = { channel: string; thread_ts: string; users: string[]; text: string; from?: string; in_thread?: string }

export function messagePeopleTool(c: ToolContext): KageTool {
  const { Title, s } = c
  return {
    name: 'message_people',
    description: `Tell people something in Slack: posts in the group DM of the owner and these people, from the owner's account (${Title} cannot join a group DM), with ${Title}'s footer under it so people see it is ${Title}. The footer names who asked on a teammate's task, or whom the news is from when you pass from on the owner's, and that person is added to the group. Returns the link: share it in the task thread with reply.`,
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      users: z.array(s).describe('Slack user ids (U...) of the people to tell, at most 8; the owner is always in the group'),
      from: s.optional().describe('Slack user id of the person the message is from, when the owner passes on someone else\'s news. Ignored on a teammate\'s task: it is always the asker.'),
      in_thread: s.optional().describe('ts of the first message of a thread in that same group DM: posts there as a reply. Pass it whenever the task says to answer in a thread (find the ts with slack_search or slack_read). Without it the message starts a new conversation'),
      text: s.describe('the message, complete on its own: what and when. The tool adds the footer, so do not write "From X:" or sign it'),
    },
    async run(args) {
      const a = args as PeopleArgs
      const key = `${a.channel}:${a.thread_ts}`
      const fromPhone = a.channel === 'whatsapp' && c.ownerOnly(a)
      if (!c.taskChannels.has(a.channel) || a.channel === 'email' || (a.channel === 'whatsapp' && !fromPhone) || (a.channel === 'voice' && !c.ownerOnly(a))) return { isError: true, text: 'refused: only a task from a Slack thread or the owner\'s own call may message people' }
      const refusal = peopleRefusal(c, a)
      if (refusal) return { isError: true, text: refusal }
      const agent = starterOf(c.o.chat)
      const asker = c.ownerNow(key) ? undefined : c.askers.get(key) ?? { id: '', name: agent ?? 'A teammate' }
      if (!asker && a.from) await c.nameMentions(`<@${a.from}>`)
      const signer = asker ?? (a.from ? { id: a.from, name: c.names[a.from] ?? a.from } : undefined)
      const people = [...new Set([...a.users, ...signer?.id ? [signer.id] : []])]
      if (people.length > 8) return { isError: true, text: 'refused: name 1 to 8 people by their Slack user id (U...)' }
      const secret = secretRefusal(a.text, { fromOwner: !asker })
      if (secret) return { isError: true, text: secret }
      const layout = layoutRefusal(a.text)
      if (layout) return { isError: true, text: layout }
      const no = await peopleApproval(c, people, a)
      if (no) return no
      return postToPeople(c, people, a, asker ? { asked: asker.name } : signer ? { from: signer.name } : {})
    },
  }
}

function peopleRefusal(c: ToolContext, a: PeopleArgs) {
  const unseen = c.unseenMention(a.text, a.users)
  if (unseen) return unseen
  const toAgent = foreignAgentRefusal([a.text, ...[...a.users, ...a.from ? [a.from] : []].map(u => `<@${u}>`)].join(' '), c.o.foreignAgents?.() ?? [])
  if (toAgent) return toAgent
  const ids = [...a.users, ...a.from ? [a.from] : []]
  if (!a.users.length || ids.some(u => !/^[UW][A-Z0-9]+$/.test(u))) return 'refused: name 1 to 8 people by their Slack user id (U...)'
  return undefined
}

async function peopleApproval(c: ToolContext, people: string[], { channel, text, in_thread }: PeopleArgs): Promise<Result | undefined> {
  const source = cardSource(c, channel)
  if (!source) return undefined
  await c.nameMentions(people.map(u => `<@${u}>`).join(' '))
  const who = people.map(u => `${c.names[u] ?? 'someone'} (${u})`).join(', ')
  return cardFor(c, source, 'message_people', `message ${who}${in_thread ? ` in the thread ${in_thread}` : ''}: ${text}`, { users: people, text, ...in_thread && { in_thread } })
}

const cardSource = (c: ToolContext, channel: string) => starterOf(c.o.chat) ?? (channel === 'whatsapp' ? 'WhatsApp' : undefined)

export async function cardFromOutside(c: ToolContext, channel: string, tool: string, step: string, input: Record<string, unknown>): Promise<Result | undefined> {
  const source = cardSource(c, channel)
  return source ? cardFor(c, source, tool, step, input) : undefined
}

async function cardFor(c: ToolContext, source: string, tool: string, step: string, input: Record<string, unknown>): Promise<Result | undefined> {
  if (!c.o.approve) return { isError: true, text: `refused: from ${source} this needs the owner's yes on a card, and this session cannot show one. Tell them to ask in Slack.` }
  if (!await c.o.approve(tool, `From ${source}: ${step}`, input)) return { isError: true, text: 'The owner said no on the Slack card. Nothing was sent.' }
  return undefined
}

async function postToPeople(c: ToolContext, people: string[], { text, in_thread }: PeopleArgs, foot: Signer): Promise<Result> {
  let dm: string
  try {
    dm = (await c.user.conversations.open({ users: people.join(',') })).channel!.id!
  } catch (e: any) {
    if (e?.data?.error === 'missing_scope') return { isError: true, text: `not sent: the Slack app needs the user scopes mpim:write and im:write. Put a draft in the group DM for the owner to send instead.` }
    throw e
  }
  return sayAsOwner(c, { channel: dm, thread: in_thread, text, foot, onlyOnOwnerAsk: false })
}

async function sayAsOwner(c: ToolContext, { channel, thread, text, foot, onlyOnOwnerAsk }: SentForPeople & { channel: string; thread?: string; text: string }): Promise<Result> {
  const missing = thread && await noThreadAt(c.user, channel, thread)
  if (missing) return { isError: true, text: `not sent: ${missing}` }
  const r = await c.user.chat.postMessage({ channel, ...thread && { thread_ts: thread }, ...ownerPost(c.Title, safeReply(text).trim(), foot), unfurl_links: false })
  c.append('posted', [channel, r.ts!, 'people'])
  c.sentForPeople.set(`${channel}:${r.ts}`, { foot, onlyOnOwnerAsk })
  const link = await c.user.chat.getPermalink({ channel, message_ts: r.ts! }).then(x => x.permalink ?? '').catch(() => '')
  return { text: `sent from the owner's account, marked ${c.Title}: ${link || channel} (channel ${channel}, ts ${r.ts}; pass these to edit_message or delete_message)` }
}

export const askedIn = (c: ToolContext, a: { channel: string; thread_ts: string }) => c.ownerAsks().some(t => t.meta.channel === a.channel && t.meta.thread_ts === a.thread_ts)

export async function changeRefusal(c: ToolContext, a: { channel: string; ts: string; text?: string }): Promise<Result | undefined> {
  const post = c.sentForPeople.get(`${a.channel}:${a.ts}`)
  if (!post) return undefined
  if (starterOf(c.o.chat)) return changeCard(c, a)
  if (post.foot.asked) return undefined
  const asks = c.ownerAsks()
  if (!c.turnIsOwners() || (post.onlyOnOwnerAsk && !asks.length)) return { isError: true, text: 'refused: the owner asked for that message, so only their own task may change it' }
  if (!asks.some(t => t.meta.channel === 'whatsapp')) return undefined
  return changeCard(c, a)
}

const changeCard = (c: ToolContext, a: { channel: string; ts: string; text?: string }) => a.text === undefined
  ? cardFromOutside(c, 'whatsapp', 'delete_message', `delete the message ${a.ts} in ${a.channel}`, a)
  : cardFromOutside(c, 'whatsapp', 'edit_message', `change the message ${a.ts} in ${a.channel} to: ${a.text}`, a)

type AsOwnerArgs = { channel: string; thread_ts: string; to: string; to_thread_ts?: string; text: string }

export function postAsOwnerTool(c: ToolContext): KageTool {
  const { Title, s } = c
  return {
    name: 'post_as_owner',
    description: `Speak for the owner where they name: a channel, a thread in it, or an existing DM, from the owner's account with ${Title}'s footer. ${Title}'s bot does not have to be in that channel. Only when the owner's own task names the place. For the task's own thread use reply, and for people named by their ids use message_people.`,
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      to: s.describe('the id of the conversation to post in: a channel (C...), a private channel or group DM (C... or G...), or a DM (D...)'),
      to_thread_ts: s.optional().describe('ts of the first message of a thread there: posts as a reply. Pass it whenever the owner names a thread or a message to answer (find the ts with slack_search or slack_read). Without it the message starts a new conversation'),
      text: s.describe('Slack mrkdwn text, in the owner\'s voice. The tool adds the footer, so do not sign it'),
    },
    async run(args) {
      const a = args as AsOwnerArgs
      if (!c.ownerActs(a) || !askedIn(c, a)) return { isError: true, text: "refused: only the owner's own task may post from their account" }
      const no = asOwnerRefusal(c, a)
      if (no) return { isError: true, text: no }
      const held = await cardFromOutside(c, a.channel, 'post_as_owner', `post as you in ${a.to}${a.to_thread_ts ? `, thread ${a.to_thread_ts}` : ''}: ${a.text}`, { to: a.to, to_thread_ts: a.to_thread_ts, text: a.text })
      if (held) return held
      try {
        return await sayAsOwner(c, { channel: a.to, thread: a.to_thread_ts, text: a.text, foot: {}, onlyOnOwnerAsk: true })
      } catch (e) {
        if (NOT_MEMBER.includes((e as { data?: { error?: string } })?.data?.error ?? '')) return { isError: true, text: `not sent: the owner's own account is not in ${a.to}. They have to join it first.` }
        throw e
      }
    },
  }
}

function asOwnerRefusal(c: ToolContext, a: AsOwnerArgs) {
  const { to, text } = a
  if (/^[UW][A-Z0-9]+$/.test(to)) return 'refused: that is a person. Use message_people to write to them'
  if (!/^[CGD][A-Z0-9]+$/.test(to)) return 'refused: name the conversation by its id (C..., G... or D...)'
  if (!text.trim()) return 'refused: the text is empty'
  return outgoingRefusal(c, a)
}

export const outgoingRefusal = (c: ToolContext, a: { channel: string; thread_ts: string; text: string }) =>
  secretRefusal(a.text, { fromOwner: c.ownerOnly(a) }) ?? layoutRefusal(a.text) ?? foreignAgentRefusal(a.text, c.o.foreignAgents?.() ?? []) ?? c.unseenMention(a.text)
