import { quoteMessage, type Ids } from '../../core/gate.ts'
import { agentTag, filesTag, postText, type SlackMessage } from '../../core/slack-message.ts'
import type { ChannelPost } from '../../runtime/channel-watch.ts'

const POST_SUBTYPES = new Set([undefined, 'bot_message', 'thread_broadcast', 'file_share'])

type Quoter = { ids: Ids; o: { title: string } }

export const quoted = (k: Quoter, m: SlackMessage, text?: string) =>
  quoteMessage({ user: m.user, ts: m.ts, text, client_msg_id: m.client_msg_id, blocks: (m as { blocks?: { block_id?: string }[] }).blocks }, k.ids.owner, { bot: k.ids.bot, title: k.o.title })

export const postOf = (k: Quoter, m: SlackMessage): ChannelPost => ({
  channel: m.channel, ts: m.ts, ...(m.user && { user: m.user }), ...(m.app_id && { app_id: m.app_id }), ...((m.bot_id || m.app_id) && { bot: true }), text: postText(m),
  quoted: quoted(k, m, postText(m) + filesTag(m)),
})

export const isChannelPost = ({ ids }: Quoter, m: SlackMessage) => !!m.channel && !m.channel.startsWith('D') && m.channel_type !== 'im' && m.channel_type !== 'mpim' && m.user !== ids.bot && POST_SUBTYPES.has(m.subtype)
  && !agentTag(ids.bot, ids.name).test(m.text ?? '')
