import { oneLine } from './text.ts'

const cut = (e: unknown) => String(e).slice(0, 120)

export type DeadJob = { job: string; place: string; tools: string[]; wake: boolean; share: boolean }
const teammateRuns = (wake: boolean) => wake ? "an event, watch or probe wake always runs with a teammate's trust" : "its runs get a teammate's trust (a teammate asked for it, or wrote in its thread)"
const shareFix = (tools: string[]) => `add ${tools.join(', ')} to sharedTools, which opens ${tools.length === 1 ? 'it' : 'them'} to every teammate's task.`
const ownJobFix = (wake: boolean) => `${wake ? 'make it a clock job' : 'set the job up again'} from your own DM with Kage`

export const NAMED_JOBS = 10

export type NoticeKind = 'incident' | 'setup' | 'update' | 'result' | 'notice'
export type Reach = 'now' | 'roundup' | 'log'
type Message = { kind: NoticeKind; reach?: Reach; waitsOnPerson?: true; line?: (...a: never[]) => string }

const MESSAGES = {
  startFailed: { kind: 'incident' },
  failuresRepeat: { kind: 'incident', reach: 'log' },
  doctorFailing: { kind: 'setup' },
  doctorRecovered: { kind: 'update', reach: 'log' },
  dailyRoundup: { kind: 'notice' },
  weeklyRetro: { kind: 'notice', reach: 'roundup' },
  probeFailing: { kind: 'incident', reach: 'log' },
  probeRefused: { kind: 'incident' },
  watchDone: { kind: 'result', reach: 'roundup' },
  whatsappDown: { kind: 'incident' },
  whatsappBack: { kind: 'update', reach: 'log' },
  scopesMissing: { kind: 'setup' },
  updated: { kind: 'update', reach: 'roundup' },
  diskLow: { kind: 'incident' },
  jobStillRuns: { kind: 'incident', line: (id: string) => `Job ${id} was not paused, so it still runs. Pause it with \`kage schedule pause ${id}\`.` },
  phonesDown: { kind: 'incident', line: () => 'Your phone cannot reach Kage: the app on your computer stopped and did not start again after 5 tries. Open Kage on the computer.' },
  yesLapsed: { kind: 'notice', line: (step: string, place: string) => `You said yes to a step in ${place}, but that yes was not used and has now expired: “${step}”. If the step is still open, ask for it again there.` },
  holdsLifted: { kind: 'result', line: (kagelet: string, n: number) => n ? `Lifted ${n} deny ${n === 1 ? 'hold' : 'holds'} on ${kagelet}. It may ask about those steps again.` : `${kagelet} has no deny holds.` },
  emailHeld: { kind: 'notice', waitsOnPerson: true, line: (to: string[], reason: string, body: string) => `Held an email reply to ${to.join(', ')} (${reason}). Send it yourself if it is fine:\n${body}` },
  emailReplyFailed: { kind: 'incident', line: (place: string, e: unknown) => `Email reply failed for ${place}: ${e}` },
  emailGivenUp: { kind: 'incident', line: (tries: number, e: unknown, mail?: string) => `I could not read a mail after ${tries} tries (${cut(e)}), so I did nothing with it${mail ? `: ${mail}` : ''}. Ask for it again if you expected one.` },
  mailboxDown: { kind: 'incident', line: (minutes: number, e: unknown) => `I have not been able to read my mailbox for about ${minutes} minutes (${cut(e)}), so mail to me gets no answer. I keep trying, and \`kage status\` shows when it works again.` },
  googleSignedOut: { kind: 'setup', line: (why: string) => `I cannot read your Google mail or calendar. ${why}` },
  emailUntagged: { kind: 'notice', line: (mail: string, name: string) => `A mail came to me alone: ${mail}. It was written without @${name} in its new text, so I did nothing and the sender does not know. To have me act, it needs @${name} in the text.` },
  whatsappHeld: { kind: 'notice', waitsOnPerson: true, line: (to: string, reason: string, text: string) => `Held a WhatsApp message to ${to} (${reason}). Send it yourself if it is fine:\n${text}` },
  githubOverCap: { kind: 'notice', reach: 'roundup', line: (perHour: number, latest: string) => `GitHub sent more than ${perHour} events this hour, so I am skipping them until the hour is up. Latest: ${latest}.` },
  githubCommentFailed: { kind: 'incident', line: (thread: string, e: unknown) => `Kage could not post on ${thread} (${cut(e)}). The fix session's report is in kage logs.` },
  githubNoThread: { kind: 'incident', line: (thread: string, url: string) => `A GitHub event for ${thread} could not open its thread here: ${url || 'no link'}` },
  githubNeedsPerson: { kind: 'notice', reach: 'roundup', line: (why: string, url: string) => `${why.replace(/\.$/, '')}. Kage did not approve it, so a person reviews it: ${url || 'no link'}` },
  githubSweepNeedsPerson: { kind: 'notice', reach: 'roundup', line: (found: string[]) => `Kage checked the open pull requests, and ${found.length} need a person:\n${found.slice(0, 10).map(f => `• ${f}`).join('\n')}${found.length > 10 ? `\n• and ${found.length - 10} more, each with a Kage policy check that says why` : ''}` },
  githubMergeRefused: { kind: 'incident', line: (pr: string, why: string, url: string) => `Kage approved release ${pr} but could not merge it: ${why}. Merge it by hand: ${url || 'no link'}` },
  githubBadPolicy: { kind: 'setup', line: (error: string) => `Kage approves nothing under a broken policy file until it is fixed: ${error}` },
  githubStillFailing: { kind: 'incident', reach: 'roundup', line: (prs: string[], e: unknown) => `GitHub kept failing for 15 minutes (${cut(e)}), so Kage has not approved ${prs.join(', ')}. The next push or finished check tries again.` },
  githubFixSpent: { kind: 'notice', line: (login: string, tries: number) => `@${login} Kage tried ${tries} fixes and this pull request is still stuck, so Kage stopped. It needs you.` },
  githubNoAccess: { kind: 'setup', line: (repo: string) => `GitHub refused Kage on ${repo} (403), so Kage cannot check its pull requests. On GitHub, open the Kage app's settings, give it access to that repo and accept any new permissions. A private repo on a free plan may also hide its branch rules.` },
  githubUnlisted: { kind: 'incident', line: () => 'GitHub has not told Kage where its app is installed for an hour, so tags on GitHub wait. Kage keeps trying each tag for a day. If this lasts, check the app key in your settings and the clock of this computer.' },
  githubFailed: { kind: 'incident', line: (e: unknown) => `A GitHub event failed here (${cut(e)}). It runs again if Kage restarts within 10 minutes; otherwise redeliver it from the app's Advanced page on GitHub.` },
  meetingOverCap: { kind: 'notice', line: (perHour: number, title: string) => `More than ${perHour} meeting transcripts came in this hour, so I am skipping them. Send "${title}" again after the hour is up.` },
  meetingNoThread: { kind: 'incident', line: (title: string) => `Notes for the meeting "${title}" could not open a thread here. Send it again.` },
  meetingFailed: { kind: 'incident', line: (e: unknown) => `A meeting transcript failed here (${cut(e)}). Send it again.` },
  smsOverCap: { kind: 'notice', line: (perHour: number) => `More than ${perHour} texts came in this hour, so I am storing them without answering until the hour is up. Each one counts in its campaign report.` },
  smsAuthFailed: { kind: 'setup', line: (code: string) => `The SMS provider refused Kage's credentials (code ${code}), so I paused the campaigns that were sending. Fix the keys in secrets.json, then resume each campaign.` },
  smsReportUnposted: { kind: 'incident', line: (tries: number, report: string) => `A campaign report did not post in its thread after ${tries} tries, so I marked the campaign done and put the report here:\n${report}` },
  smsReplyBlocked: { kind: 'incident', line: (place: string, known: boolean) => `A text reply to ${place} did not go out: ${known ? 'they asked for no more texts' : 'Kage does not know that number'}.` },
  whatsappSendFailed: { kind: 'incident', line: (place: string, e: unknown) => `A WhatsApp message to ${place} did not go out (${cut(e)}). Send it yourself, or ask me again when WhatsApp is back.` },
  privateNote: { kind: 'notice', line: (where: string, text: string) => `${where}: ${text}` },
  whatsappTakenOver: { kind: 'notice', line: (where: string) => `I now answer new messages in ${where} as you, for an hour. To stop me, type in that chat yourself, or tag me there and say stop.` },
  whatsappEnded: { kind: 'incident', line: (where: string, why: string) => `I stopped answering in ${where}: ${why}. To hand it over again, tag me there and ask me to take care of it.` },
  whatsappUnanswered: { kind: 'incident', line: (where: string) => `Someone wrote in ${where} while my reply went out, and I do not answer there on my own. Read it yourself, or tag me there.` },
  whatsappStandInFailed: { kind: 'incident', line: (where: string, e: unknown) => `I could not answer for you in ${where} (${cut(e)}), so they wait for a reply. Write to them yourself.` },
  callOver: { kind: 'result', line: (text: string) => `A call ended before I could say this:\n${text}` },
  smsReplyFailed: { kind: 'incident', line: (place: string, code: string) => `A text reply to ${place} did not go out: the SMS provider said ${code}.` },
  afkP0: { kind: 'incident', line: (who: string, where: string, note: string, callFailed: string | undefined) => `:rotating_light: P0 from ${who} in ${where}: ${note}\n${callFailed ? `Could not phone you (${callFailed}).` : 'Calling you now.'}` },
  afkHeld: { kind: 'notice', waitsOnPerson: true, line: (who: string, where: string, why: string, reply: string) => `Held a reply to ${who} in ${where} (${why}). Post it yourself if it is fine:\n${reply}` },
  afkReplied: { kind: 'result', line: (urgency: string, who: string, where: string, note: string, reply: string) => `${urgency === 'p0' || urgency === 'high' ? ':exclamation: ' : ''}Replied to ${who} in ${where}: ${note}\n> ${reply.replace(/\n/g, '\n> ')}` },
  agentLoopStopped: { kind: 'incident', line: (agent: string, place: string, loop: string) => `I stopped answering agent \`${agent}\` in ${place}: ${loop}. Its posts are dropped while it is over the limit. A thread over the limit opens again when a person writes in it.` },
  slackDown: { kind: 'incident', line: () => 'Slack has not reconnected for 6 minutes, so I may miss tags. I keep retrying. If it lasts, run `kage logs` on the Mac.' },
  jobNeverRuns: { kind: 'setup', line: (job: string, place: string, tools: string[], wake: boolean, share: boolean) => `Job ${job} in ${place} needs ${tools.join(', ')}, but ${teammateRuns(wake)}, which cannot use ${tools.join(', ')}, so it runs no turn and never will. To fix it, ${share ? shareFix(tools) : `${ownJobFix(wake)}, then run \`kage schedule rm ${job}\` to remove this one.`}` },
  jobsNeverRun: { kind: 'setup', line: (jobs: DeadJob[]) => `${jobs.length} jobs run no turn and never will, because their runs get a teammate's trust, which cannot use the tools they need:\n${jobs.slice(0, NAMED_JOBS).map(j => `• Job ${j.job} in ${j.place} needs ${j.tools.join(', ')}. To fix it, ${j.share ? shareFix(j.tools) : `${ownJobFix(j.wake)}, then run \`kage schedule rm ${j.job}\` to remove this one.`}`).join('\n')}${jobs.length > NAMED_JOBS ? `\n• and ${jobs.length - NAMED_JOBS} more, in my next message` : ''}` },
  jobStepBlocked: { kind: 'setup', line: (job: string, place: string, tools: string[], wake: boolean, share: boolean) => `Job ${job} in ${place} needs ${tools.join(', ')}, but ${teammateRuns(wake)}, which cannot use ${tools.join(', ')}, so its runs cannot do that step. To fix it, ${share ? shareFix(tools) : `${ownJobFix(wake)}.`}` },
  eventJobsPaused: { kind: 'setup', line: (n: number) => `${n} event job${n === 1 ? ' is' : 's are'} paused because tripwires are off. Run \`kage config set tripwires.on true\` to turn ${n === 1 ? 'it' : 'them'} back on.` },
  jobsOverBudget: { kind: 'notice', line: (spent: string, cap: string) => `Jobs are held: they spent ${spent} today, at the daily job budget of ${cap} (jobs.dailyUsd). They run again after midnight, or when you raise the budget. Probes keep checking, and nothing they find is lost.` },
  jobHookOff: { kind: 'setup', line: (job: string) => `A webhook call for job ${job} could not run: job webhooks are off (tripwires.hookPort is 0, or tripwires.on is false). The call was dropped.` },
  cronImportBad: { kind: 'setup', line: () => 'Could not read the cron jobs exported from the panes (crons-import.json.bad). Watchers may need setting up again.' },
  settingsUnplaced: { kind: 'setup', line: (unplaced: string) => `Kage moved its settings into config.json. It could not place these old lines, so they sit under "unknown": ${unplaced}. Tell me what each one is for, and I will help place it.` },
  settingsRejected: { kind: 'setup', line: (reason: string) => `Kage did not apply your last settings change and keeps the last good ones: ${reason}` },
  updateNpmFailed: { kind: 'setup', line: (code: string) => `Kage pulled new code, but \`npm ci\` failed, so it stays on the code it runs. Run \`npm ci\` in ${code}, then \`kage restart\`.` },
  releaseHeld: { kind: 'update', reach: 'roundup', line: (sha: string, why: string) => `Kage did not release ${sha.slice(0, 7)}, which ran 24 hours on this hub: ${why}. It checks again every hour.` },
  releaseStopped: { kind: 'incident', line: (skip: string) => `Kage's release stopped part way: ${skip}.` },
  released: { kind: 'update', reach: 'roundup', line: (version: string | undefined, url: string | undefined) => `Released Kage v${version}. <${url}|Release notes>` },
  followEnded: { kind: 'result', line: (where: string, why: string) => `I stopped carrying on the conversation in ${where}: ${why}. Say so if I should go on.` },
  followHeld: { kind: 'notice', waitsOnPerson: true, line: (where: string, why: string, text: string) => `I did not post this as you in ${where} (${why}). Send it yourself if it is fine:\n${text}` },
  followMissed: { kind: 'incident', line: (where: string) => `A message in ${where}, where I carry on for you, reached no session, so nobody answered it.` },
  noticeRefused: { kind: 'incident', line: (where: string, text: string) => `Slack did not take this note for ${where}: ${text}` },
  followNote: { kind: 'notice', line: (where: string, text: string) => `In ${where}, where I carry on for you: ${text}` },
  jobEnded: { kind: 'result', reach: 'roundup', line: (job: string, place: string, day: string) => `Job ${job} in ${place} reached its end date (${day}), so it will not run again.` },
  jobsMissed: { kind: 'incident', reach: 'roundup', line: (jobs: string[], hours: number) => `Kage was off or busy for more than ${hours} hours, so ${jobs.length === 1 ? 'this job' : 'these jobs'} missed a run: ${jobs.join(', ')}. ${jobs.length === 1 ? 'It runs' : 'They run'} again at the next set time. To run one now, use \`kage schedule run <job>\`.` },
  appCheckFailed: { kind: 'incident', line: (job: string, place: string) => `Job ${job} could not start in ${place} after 3 tries, so its result is missing. Run \`kage schedule run ${job}\` to try again.` },
  kageletBroken: { kind: 'setup', line: (name: string, why: string) => `Kagelet ${name} does not run: ${why}. Fix its file, or run \`kage kagelet archive ${name}\`.` },
  onceCut: { kind: 'incident', line: (job: string, place: string) => `The one-time job ${job} in ${place} was cut off, so it may not have finished. Look there, and set it again if you still need it.` },
  runLost: { kind: 'incident', reach: 'roundup', line: (job: string, place: string) => `Job ${job} in ${place} missed a run: Claude could not be reached for 12 hours. It runs again at its next time.` },
  handedResult: { kind: 'result', line: (name: string, place: string, result: string) => `The ${name} kagelet finished for ${place}:\n${result}` },
  draftWarned: { kind: 'incident', line: (name: string, place: string, body: string) => `The ${name} kagelet's draft for ${place}:\n${body}` },
  handedAlone: { kind: 'result', line: (name: string, body: string) => `The ${name} kagelet's handed work ended, and no chat waits for it:${body}` },
  limitsUnread: { kind: 'setup', line: (why: string) => `I ${why}. Repair the file. Kage tries handed work again for an hour.` },
  resultUntold: { kind: 'incident', line: (name: string, tries: number) => `The ${name} kagelet finished, but ${tries} turns ended before its chat had the result. It is on the waiting list.` },
  nothingSent: { kind: 'notice', line: (place: string, wrote: string, afterRestart: boolean) => `${place}: I finished and sent nothing there${afterRestart ? ' since the restart' : ''}.${wrote.trim() && ` I wrote:\n${wrote.trim().slice(0, 1500)}`}` },
  turnUnfinished: { kind: 'incident', line: (place: string, line: string) => `${place}: ${line}` },
  turnQuiet: { kind: 'incident', line: (place: string, span: string, inThread: boolean) => `${place}: no progress for ${span}, so a run there may be stuck. ${inThread ? 'I said so in its thread. To end it, tag me there with `stop now`.' : 'To stop it, run `kage top`, pick it and press x.'}` },
  messagesLost: { kind: 'incident', line: (lines: string[], count: number) => [
    `I did not act on ${count} message${count === 1 ? '' : 's'} I had heard. Ask me again if you still want it done.`,
    ...lines.map(l => `• ${l}`),
    ...count > lines.length ? [`• and ${count - lines.length} more`] : [],
  ].join('\n') },
  missedMessages: { kind: 'incident', line: (links: string[], count: number, more: boolean) => [
    count ? `I was not connected and did not act on ${count} message${count === 1 ? '' : 's'} for me. Send ${count === 1 ? 'it' : 'them'} again if still wanted.` : 'I was not connected and could not read everything sent to me.',
    ...links.map(l => `• ${l}`),
    ...count > links.length && links.length ? [`• and ${count - links.length} more`] : [],
    ...count && more ? ['There may be more that I could not read.'] : [],
  ].join('\n') },
  whatsappMissed: { kind: 'incident', line: (items: { hours: number; text: string }[], more: boolean) => [
    items.length ? `WhatsApp reached me late, so I did not act on ${items.length} message${items.length === 1 ? '' : 's'} of yours. Send ${items.length === 1 ? 'it' : 'them'} again if still wanted.` : 'I was not connected to WhatsApp and could not read everything you sent.',
    ...items.slice(0, 20).map(i => `• ${i.hours} h ago: ${i.text}`),
    ...items.length > 20 ? [`• and ${items.length - 20} more`] : [],
    ...items.length && more ? ['There may be more that I could not read.'] : [],
  ].join('\n') },
  whatsappReadBlocked: { kind: 'setup', line: () => 'I could not read WhatsApp for tags the webhook may have missed, several checks in a row. Run `docker logs kage-waha` to see why. I will not say this again until it has worked.' },
  catchUpBlocked: { kind: 'setup', line: (what: string, code: string) => `I could not look for ${what} sent while I was not connected: Slack said ${code}. Fix it with \`kage slack upgrade\` or \`kage slack save\`. I will not say this again until it has worked.` },
  signInAgain: { kind: 'setup', line: (connectors: string[], jobs: number) => `Please sign in to ${connectors.join(', ')} again (claude.ai, Settings, Connectors, or /mcp in Claude Code). ${jobs === 1 ? '1 job waits for it, and goes on by itself once it is back' : `${jobs} jobs wait for it, and go on by themselves once it is back`}.` },
  scriptRead: { kind: 'notice', reach: 'roundup', line: (job: string, what: string) => `I read an edited script and let its check run again: “${oneLine(job.split(/(?<=[.!?])\s|\n/)[0]!).slice(0, 120)}”. ${oneLine(what).slice(0, 200)}` },
  scriptAsk: { kind: 'setup', line: (job: string, why: string) => `A check stopped because its script was edited: “${oneLine(job.split(/(?<=[.!?])\s|\n/)[0]!).slice(0, 120)}”. ${why} Tell me here to let it run or to remove the check.` },
  watchBlind: { kind: 'incident', line: (watch: string, ms: number) => `A watch has seen nothing for ${Math.round(ms / 3600_000)} hours, and I could not repair it: “${oneLine(watch.split(/(?<=[.!?])\s|\n/)[0]!).slice(0, 120)}”. Tell me here to look at it with you.` },
  limitLost: { kind: 'incident', line: (lost: string[]) => `After the usage limit, ${lost.length} held message${lost.length === 1 ? '' : 's'} could not be resumed: ${lost.join(', ')}. Ask again in ${lost.length === 1 ? 'its thread' : 'their threads'}.` },
} as const satisfies Record<string, Message>

type MessageId = keyof typeof MESSAGES
type LineId = { [Id in MessageId]: (typeof MESSAGES)[Id] extends { line: unknown } ? Id : never }[MessageId]
type OwnerLines = { [Id in LineId]: (...a: Parameters<(typeof MESSAGES)[Id]['line']>) => string }
const messages: Record<string, Message> = MESSAGES

const RECENT = 100
const said = new Map<string, string>()

function remember(id: string, text: string): string {
  said.delete(text)
  said.set(text, id)
  if (said.size > RECENT) said.delete(said.keys().next().value!)
  return text
}

export const ownerLines = Object.fromEntries(Object.entries(messages).flatMap(([id, { line }]) =>
  line ? [[id, (...a: never[]) => remember(id, line(...a))]] : [])) as OwnerLines

const messageOf = (text: string): Message | undefined => messages[said.get(text) ?? '']

export const reachOf = (text: string): Reach => messageOf(text)?.reach ?? 'now'

export const ownerNotice = (id: Exclude<MessageId, LineId>, text: string) => remember(id, text)
export const noticeOf = (text: string) => said.get(text) ?? 'other'
export const noticeKind = (text: string): NoticeKind => messageOf(text)?.kind ?? 'notice'
const URGENT_MARK = ':exclamation: '
export const parkable = (text: string): boolean => {
  const message = messageOf(text)
  return (message?.kind === 'notice' || message?.kind === 'result') && !message.waitsOnPerson && !text.startsWith(URGENT_MARK)
}
