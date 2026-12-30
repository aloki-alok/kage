import { z } from 'zod'
import { foreignAgentRefusal } from '../../core/agents.ts'
import { appWaitingRow, askThread, openWaiting, optionsOf, ownerMayBeAsked, silenceLine } from '../../core/ledgers.ts'
import { emailBody } from '../../core/email.ts'
import { briefRefusal, readBrief, withBrief } from '../../core/ask-brief.ts'
import { findSecret, layoutRefusal, secretRefusal } from '../../core/outbound.ts'
import { oneLine } from '../../core/text.ts'
import { savedReply } from '../../core/reply-patterns.ts'
import type { KageTool, Result, ToolContext } from '../kage-tools.ts'
import { pullLink } from '../../core/handled.ts'
import { isLearnable, savedLine } from '../../core/trust.ts'
import { trustVerdict, typedAsk } from './trust-ask.ts'
import { ABOUTS } from '../../core/roundup.ts'
import { keptForRoundup, ownerReplyTooLong } from './owner-reply.ts'
import { isOffSlack, type OffSlack } from '../../core/conversations.ts'
import { judgeAsk, policyFor } from './ask-judge.ts'

type ReplyArgs = { about?: string; detail?: boolean; on_issue?: boolean; channel: string; thread_ts: string; text: string; private?: boolean; owner_asked?: boolean; waiting?: string; waiting_on?: string; draft?: string; draft_like?: string; kind?: string; reach?: string; mark?: keyof typeof MARKS; wide?: boolean; tag_agent?: boolean; options?: string[]; waits_on_pr?: string; stops_job?: string; brief?: unknown }

const MARKS = { ack: '', question: 'scroll', answer: 'dagger_knife', done: 'crossed_swords' } as const
const ASKED_OWNER_ALREADY = 'not sent: you already asked the owner once about this in this thread and they replied, so their messages since are the answer, or you asked three things here today. A choice about work a person can undo is yours: decide it and report after. A one-way step they did not order stays undone. Post the reply again without waiting. For that step, say that nothing is done yet and ask for their yes in the reply itself: what it does, how much, on what, the cost and who pays. Tag the owner if the thread is not theirs.'
const HUB_DOWN = 'not sent: Kage is restarting. Wait a few seconds and send it again.'
const IN_APP = 'shown in the Kage app'

export function replyTool(c: ToolContext): KageTool {
  const dmLinkHeld = dmLinkGuard()
  const { Title, s } = c
  return {
    name: 'reply',
    description: c.o.slack === false ? 'Answer the owner. They read it in the Kage app. private=true sends it there as a note of its own.' : `Reply to the owner in Slack: in the thread the task came from, or privately in their DM with ${Title}.`,
    shape: {
      channel: s.describe('channel attribute from the task tag'),
      thread_ts: s.describe('thread_ts attribute from the task tag'),
      text: s.describe('Slack mrkdwn text'),
      private: z.boolean().optional().describe(`true sends it to the owner's DM with ${Title} instead of the thread`),
      owner_asked: z.boolean().optional().describe('true only when the owner\'s own task line asks to post this secret in the thread. Ignored on a teammate\'s task.'),
      waiting: s.optional().describe('If this reply asks a question or offers something and the work waits on the answer: one line naming what waits ("Open a PR for lock_id?"). It stays on the waiting list until this thread gets a new task, even when the reply is private.'),
      waiting_on: s.optional().describe(`With waiting: whose answer the work waits on. "owner" only for a one-way step (a deploy, a prod or database write, ${policyFor(c.o) ? 'a merge into a protected branch' : 'a merge'}, money, a send, a delete), a product or business choice, or something only the owner knows. Inside a job the owner already approved, decide the step yourself. A teammate's own test, data or decision: their Slack id (U...), and the reply tags them; it stays off the owner's waiting list.`),
      draft: s.optional().describe('With waiting_on "owner" on a teammate\'s question that needs the owner: the answer you would post in this thread for the owner, written as Kage, if they agree. The owner can post it with one word from their inbox. Plain text, with no mention, tag or masked link. Never a promise of a price, a date, a deploy or a decision.'),
      draft_like: s.optional().describe("With draft: the owner's words from owner-replies.md in your memory that the draft copies. The owner sees them under the draft."),
      options: z.array(z.string()).max(4).optional().describe('With waiting and waiting_on "owner": 2 to 4 short answers the owner can pick in the Kage app instead of typing. Each is one line under 80 characters, written as the words the owner would send. List the same answers in the message text for Slack readers.'),
      brief: z.object({ about: s, now: s, pick: s }).partial().optional().describe('Needed with waiting and waiting_on "owner". Three plain lines, at most 240 characters each, for an owner who has just woken up and forgot this work. about: what the thing is and who it affects, from zero, with no PR number, job id, path or name only this thread uses. now: what happened and what is proven. pick: what you would do, why, and what happens if they wait.'),
      waits_on_pr: s.optional().describe('With waiting and waiting_on "owner", when the ask is done once one GitHub pull request is merged ("Merge the login fix?"): its full link. Kage then closes the ask by itself after the merge. Leave it out when the owner must still answer something after the merge.'),
      stops_job: s.optional().describe('With waiting and waiting_on "owner", when you ask whether to stop one scheduled job of this thread: its id. If the owner never answers, Kage pauses that job and tells them how to bring it back.'),
      on_issue: z.boolean().optional().describe('Only while a GitHub tag waits in this thread. true on the one reply that answers it: Kage also posts that reply on the public issue. false on any other reply that finishes something: it stays in Slack.'),
      ...c.o.calm?.on() && {
        about: z.enum(ABOUTS).optional().describe('Needed on every post of a scheduled run in the owner\'s DM. customers_hurt: something is broken for customers now, also when you phoned somebody about it. needs_owner: the owner must do something now. asked_for: this very post is what they asked to get at this time (a lesson, a reminder). These three post at once. news: something changed and nobody has to act now, such as a daily report with a change in it, a number that moved, or trouble you can fix yourself. all_fine: a check that passed or a report with nothing to act on. These two wait for the daily roundup.'),
        detail: z.boolean().optional().describe('In the owner\'s DM: true only when the owner\'s own message asked for the detail, a list, a draft or a document. Without it a reply there is about 40 words, and one over 60 is not sent.'),
      },
      wide: z.boolean().optional().describe('true only for a log or code where wrapped lines are fine. Never for a table.'),
      tag_agent: z.boolean().optional().describe('On a task another agent posted: true only when that agent must read this post (the answer to its ask, or a question to it). An agent hears only posts that tag it, so acks, progress and thanks stay untagged.'),
      kind: s.optional().describe('With waiting and waiting_on owner, when a teammate\'s task needs the owner\'s yes: what kind of step it is (prod-read, site-read, repo-read, or one that always asks: ssm-relay, money, delete, send-outside, prod-deploy, prod-write, prod-shell, secret, product, owner-shell). With reach. Once the owner said yes to this kind and reach for that teammate, Kage does not ask again.'),
      reach: s.optional().describe('With kind: what the step touches. prod-read: a read route name from the settings. site-read: the site, kept as its host. repo-read: the repo, kept as host/owner/name (a bare owner/name means GitHub). Other kinds: a few words.'),
      mark: z.enum(['ack', 'question', 'answer', 'done']).optional().describe('What this reply is, shown as a reaction on the task message: ack ("On it", no reaction), question (you need their answer to go on), answer (a quick question answered), done (the task is finished). Leave it out only on the reply that finishes the task.'),
    },
    async run(args) {
      const a = args as ReplyArgs
      const key = `${a.channel}:${a.thread_ts}`
      const origin = turnOrigin(c)
      const toDm = a.private === true || a.channel === c.o.botDm()
      const noStop = stopRefusal(c, a)
      if (noStop) return { isError: true, text: noStop }
      const noBrief = staysOnList(a) ? briefRefusal(a.brief) : undefined
      if (noBrief) return { isError: true, text: noBrief }
      const notTheirs = staysOnList(a) ? await judgeAsk(c, { key, text: a.text, waiting: ownerAsk(a)!, kind: a.kind, reach: a.reach, stops_job: a.stops_job }) : undefined
      if (notTheirs) return notTheirs
      if (a.stops_job) sayWhatSilenceDoes(a)
      if (toDm && origin === 'mac') return appReply(c, a)
      if (a.private && origin && origin !== 'mac' && origin !== c.o.botDm() && c.o.ownerChannel?.() === 'app') return keptForRoundup(c, a) ?? keepPlainAsk(c, a, key)
      if (!a.private && !c.taskChannels.has(a.channel)) return { isError: true, text: 'refused: no task came from that channel; use private=true' }
      const refusal = replyRefusal(c, a, key, dmLinkHeld)
      if (refusal) return { isError: true, text: refusal }
      const kept = toDm ? keptForRoundup(c, a) : undefined
      if (kept) return kept
      const long = toDm ? ownerReplyTooLong(c, a) : undefined
      if (long) return { isError: true, text: long }
      return await offSlackReply(c, a, key) ?? await slackReply(c, a, key)
    },
  }
}

function offeredOptions(a: ReplyArgs): string[] | undefined {
  if (a.options === undefined) return undefined
  if (!Array.isArray(a.options)) return undefined
  return optionsOf(JSON.stringify(a.options.map(o => typeof o === 'string' ? oneLine(o).trim() : '')))
}

function turnOrigin(c: ToolContext): string | undefined {
  const turn = c.o.turn?.()
  if (turn?.some(t => t.meta?.channel === 'mac')) return 'mac'
  const fromTurn = turn?.find(t => t.meta?.channel)?.meta.channel;
  if (fromTurn) return fromTurn;
  return c.taskChannels.size === 1 ? [...c.taskChannels][0] : undefined;
}

function replyRefusal(c: ToolContext, a: ReplyArgs, key: string, dmLinkHeld: (text: string) => string | undefined) {
  return followedRefusal(c, a) ?? issueRefusal(c, a) ?? (a.options !== undefined && !(a.waiting?.trim() && a.waiting_on?.trim() === 'owner') ? 'not sent: options go with waiting and waiting_on "owner", so the answers wait on the owner' : undefined)
    ?? (a.options !== undefined && !offeredOptions(a) ? 'not sent: options take 2 to 4 answers, each one line under 80 characters' : undefined)
    ?? secretRefusal(a.text, { private: a.private, ownerAsked: a.owner_asked, fromOwner: c.ownerNow(key) })
    ?? (a.draft && findSecret(a.draft) ? 'not sent: the draft looks like it holds a key or secret. Write it without one' : undefined)
    ?? (a.draft && /[<>]/.test(a.draft) ? 'not sent: a draft is plain text, with no mention, tag or masked link. Write names and bare URLs' : undefined)
    ?? (a.private ? undefined : foreignAgentRefusal(a.text, c.o.foreignAgents?.() ?? [], [c.agents.get(key)?.tag]) ?? c.unseenMention(a.text) ?? (a.channel.startsWith('D') ? undefined : dmLinkHeld(a.text)))
}

function followedRefusal(c: ToolContext, a: ReplyArgs) {
  const followed = c.followed.task()
  if (!followed) return undefined
  if (a.draft) return 'not sent: in a conversation you carry on for the owner there is no draft. Ask the owner with private=true, and answer here yourself once they say what to write'
  if (a.waiting?.trim() && a.waiting_on?.trim() === 'owner' && !a.private) return 'not sent: the people here do not see what waits on the owner. Ask the owner with private=true'
  if (followed.guest && (a.kind || a.reach)) return 'not sent: nothing here can be saved as a yes for this person. Ask the owner without kind and reach'
  return undefined
}

const finishes = (a: ReplyArgs) => !a.private && !a.waiting?.trim() && a.mark !== 'ack' && a.mark !== 'question'

function issueRefusal(c: ToolContext, a: ReplyArgs) {
  if (a.on_issue && !finishes(a)) return 'not sent: only the reply that answers a GitHub tag goes on its issue, never an ack, a question or a private reply. Send this one without on_issue'
  if (a.on_issue && c.followed.task()) return 'not sent: this conversation is not a GitHub tag. Send it without on_issue'
  if (!c.o.tagWaits) return undefined
  const waits = !c.followed.task() && c.o.tagWaits()
  if (a.on_issue && !waits) return 'not sent: no GitHub tag waits for an answer in this thread. Send it without on_issue'
  if (waits && finishes(a) && a.on_issue === undefined) return 'not sent: a GitHub tag in this thread still waits for its answer. Send this again with on_issue true if it answers the tag, which also posts it on the public issue, or with on_issue false to keep it in Slack'
  return undefined
}

const OFF_SLACK_REPLIES: Record<OffSlack, (c: ToolContext, a: ReplyArgs, key: string) => Promise<Result | undefined> | Result | undefined> = {
  mac: (c, a) => appReply(c, a),
  voice(c, a) {
    if (a.private) return { isError: true, text: 'refused: a voice call has no private reply' }
    if (c.o.send({ type: 'voice', text: a.text }) === false) return { isError: true, text: HUB_DOWN }
    return { text: 'spoken to the caller' }
  },
  async sms(c, a, key) {
    if (a.private) return { isError: true, text: 'refused: a text conversation has no private reply' }
    if (!c.ownerTask.has(key)) return { isError: true, text: 'refused: no task came from that text conversation' }
    if (!c.o.approve) return { isError: true, text: 'refused: a text needs the owner\'s yes on a Slack card, and this session cannot show one' }
    if (!await c.o.approve('reply', `Text to SMS contact ${a.thread_ts}: ${a.text}`, { text: a.text })) return { isError: true, text: 'The owner said no on the Slack card. Nothing was sent.' }
    if (c.o.send({ type: 'sms', text: a.text }) === false) return { isError: true, text: HUB_DOWN }
    return { text: 'texted after the owner\'s yes' }
  },
  whatsapp(c, a) {
    if (a.private) return undefined
    if (c.o.send({ type: 'wa', text: a.text }) === false) return { isError: true, text: HUB_DOWN }
    return { text: 'handed to the guard: it goes out as the owner, or to their Slack DM if the guard holds it' }
  },
  email(c, a) {
    if (a.private) return undefined
    if (!emailBody(a.text, '').trim()) return { isError: true, text: 'refused: the mail would be empty. Write the reply in the text' }
    if (c.o.send({ type: 'mail', text: a.text }) === false) return { isError: true, text: HUB_DOWN }
    return { text: 'handed to the mail check: it goes to everyone on the thread, or to the owner if the check holds it' }
  },
  github(c, a) {
    if (a.private) return undefined
    if (c.o.send({ type: 'gh', text: a.text }) === false) return { isError: true, text: HUB_DOWN }
    return { text: 'commented on the pull request as the app' }
  },
}

function offSlackReply(c: ToolContext, a: ReplyArgs, key: string) {
  return isOffSlack(a.channel) ? OFF_SLACK_REPLIES[a.channel]!(c, a, key) : undefined
}

function appReply(c: ToolContext, a: ReplyArgs): Result {
  const chat = c.o.turn?.().findLast(t => t.meta.channel === 'mac')?.meta.thread_ts ?? (a.channel === 'mac' ? a.thread_ts : undefined)
  const ask = ownerAsk(a)
  if (chat) countAppPost(c, `mac:${chat}`)
  if (!chat || !ask) return { text: IN_APP }
  const key = askThread({ channel: 'mac', thread_ts: chat }, c.o.botDm())
  if (alreadyWaiting(c, key, ask)) return { text: IN_APP }
  for (const old of openWaiting(c.ledger('waiting')).filter(i => i.thread === key && i.app)) c.append('waiting', appWaitingRow('expired', key, old.what))
  c.append('waiting', askRow(appWaitingRow('open', key, ask, offeredOptions(a)), a))
  return { text: IN_APP }
}

function countAppPost(c: ToolContext, key: string) {
  const job = c.job()
  c.append('posted', ['mac', String(Date.now() / 1000), 'app', key, ...job ? [job] : []])
}

const ownerAsk = (a: ReplyArgs) => a.waiting_on?.trim() === 'owner' ? a.waiting?.trim() : undefined

function keepPlainAsk(c: ToolContext, a: ReplyArgs, key: string): Result {
  const ask = ownerAsk(a)
  if (!ask) {
    if (!c.o.tellOwner) return { isError: true, text: HUB_DOWN }
    c.o.tellOwner(a.text)
    countAppPost(c, key)
    return { text: IN_APP }
  }
  if (!alreadyWaiting(c, key, ask) && !ownerMayBeAsked(c.ledger('waiting'), key, Date.now(), ask)) return { isError: true, text: ASKED_OWNER_ALREADY }
  if (!alreadyWaiting(c, key, ask)) c.append('waiting', askRow(withOptions(['open', key, c.links.get(key) ?? '', ask], offeredOptions(a)), a))
  countAppPost(c, key)
  return { text: IN_APP }
}

const alreadyWaiting = (c: ToolContext, key: string, ask: string) => openWaiting(c.ledger('waiting')).some(i => i.thread === key && i.what.trim().toLowerCase() === ask.toLowerCase())

function withOptions(cells: string[], offered: string[] | undefined): string[] {
  if (!offered) return cells
  return [...cells, ...Array<string>(Math.max(0, 10 - cells.length)).fill(''), JSON.stringify(offered)]
}

const staysOnList = (a: ReplyArgs) => Boolean(ownerAsk(a)) && (a.channel === 'mac' || a.private === true || !isOffSlack(a.channel))
const askRow = (cells: string[], a: ReplyArgs) => withBrief(withPull(cells, a), readBrief(a.brief))

const PULL_CELL = 12
function withPull(cells: string[], a: ReplyArgs): string[] {
  const pull = pullLink(a.waits_on_pr), job = a.stops_job
  return pull || job ? [...cells, ...Array<string>(PULL_CELL - cells.length).fill(''), pull ?? '', ...job ? [job] : []] : cells
}

function stopRefusal(c: ToolContext, a: ReplyArgs): string | undefined {
  const id = a.stops_job
  if (!id) return undefined
  if (a.channel !== 'mac' && !a.private && Object.hasOwn(OFF_SLACK_REPLIES, a.channel)) return 'not sent: stops_job works only in Slack and in the Kage app. Ask the owner there, with private=true.'
  if (!ownerAsk(a)) return 'not sent: stops_job goes with waiting and waiting_on "owner"'
  if (c.jobRun() ? c.job() !== id : !c.ownerActs(a)) return 'not sent: only the owner\'s own task, or a run of that job, may ask to stop a job. Post the reply again without stops_job.'
  if (id.startsWith('kagelet-') || !c.o.schedules?.list().some(j => j.id === id && j.recurring)) return `not sent: ${id} is not a repeating job of this thread. The schedules tool lists them.`
  return undefined
}

function sayWhatSilenceDoes(a: ReplyArgs) {
  const line = silenceLine(a.stops_job!)
  a.waiting = `${a.waiting!.trim()} ${line}`
  a.text = `${a.text}\n${line}`
}

async function slackReply(c: ToolContext, a: ReplyArgs, key: string): Promise<Result> {
  const ask = a.waiting?.trim(), on = a.waiting_on?.trim(), draft = on === 'owner' ? oneLine(a.draft ?? '').slice(0, 1500) : ''
  const like = draft && a.draft_like ? savedReply(c.ledger('reply-patterns'), a.draft_like) ?? '' : ''
  if (ask && on !== 'owner' && !/^[UW][A-Z0-9]{2,}$/.test(on ?? '')) return { isError: true, text: 'not sent: with waiting, set waiting_on to "owner" or the Slack id (U...) of the person who must answer' }
  if (ask && on !== 'owner' && a.private) return { isError: true, text: 'not sent: a teammate cannot see the owner\'s DM. Ask them in the thread, or set waiting_on to "owner"' }
  const waitedOn = !ask || a.private ? undefined : on !== 'owner' ? on : c.ownerNow(key) ? undefined : c.o.owner()
  if (waitedOn && !a.text.includes(`<@${waitedOn}>`)) a.text = `<@${waitedOn}>${/^(```|\|)/.test(a.text) ? '\n' : ' '}${a.text}`
  if (ask && on === 'owner' && !alreadyWaiting(c, key, ask) && !ownerMayBeAsked(c.ledger('waiting'), key, Date.now(), ask)) return { isError: true, text: ASKED_OWNER_ALREADY }
  const typed = ask && on === 'owner' ? typedAsk(c, key, a.kind, a.reach) : undefined
  if (typed && 'text' in typed) return typed
  const verdict = ask && on === 'owner' ? trustVerdict(c, key, ask, typed) : { would: '' }
  if ('result' in verdict) return verdict.result
  if (typed && isLearnable(typed.kind) && (c.o.trust?.mode() ?? 'off') !== 'off') a.text = `${a.text}\n_${savedLine(typed)}_`
  const layout = layoutRefusal(a.text, a)
  if (layout) return { isError: true, text: layout }
  const posted = a.private ? await c.post(key, c.o.botDm(), c.dmThread.get(key), a.text) : await c.post(key, a.channel, a.thread_ts, a.text, a.tag_agent ? { tag: c.agents.get(key)?.tag } : {}, a.mark === 'ack')
  if ('held' in posted) return { isError: true, text: posted.held }
  const { via, where: at } = posted
  markTask(c, key, a.mark)
  if (a.on_issue) c.o.send({ type: 'ghtag', text: a.text })
  if (ask && on === 'owner' && !alreadyWaiting(c, key, ask)) {
    const cells = ['open', key, c.links.get(key) ?? '', ask, ...typed ? [typed.kind, typed.reach, typed.who, verdict.would] : draft ? ['', '', '', ''] : [], ...draft ? [draft] : [], ...like ? [like] : []]
    c.append('waiting', askRow(withOptions(cells, offeredOptions(a)), a))
  }
  const unnamed = draft && a.draft_like && !like ? '. draft_like dropped: those are not words of a saved owner reply' : ''
  return { text: `sent via ${via} (${at}; pass these to edit_message or delete_message)${unnamed}` }
}

function markTask(c: ToolContext, key: string, mark: ReplyArgs['mark']) {
  const emoji = MARKS[mark ?? 'done']
  if (!emoji) return
  for (const origin of c.unanswered.get(key) ?? []) c.react(origin.channel, origin.ts, emoji)
  if (mark !== 'question') c.unanswered.delete(key)
}

function dmLinkGuard() {
  const held = new Set<string>()
  return (text: string) => {
    const fresh = [...text.matchAll(/slack\.com\/archives\/(D[A-Z0-9]+)\/p\d+/g)].map(x => x[0]).filter(l => !held.has(l))
    for (const l of fresh) held.add(l)
    return fresh.length ? `not sent: ${fresh.join(', ')} links a private DM, and everyone in this thread would see it. Say the message went out, in one line, with no link and no summary of what it said. If the asker asked for the link, send the same message again and it goes.` : undefined
  }
}
