import { oneLine } from './text.ts'

const cut = (e: unknown) => String(e).slice(0, 120)

export type DeadJob = { job: string; place: string; tools: string[]; wake: boolean; share: boolean }
const teammateRuns = (wake: boolean) => wake ? "an event, watch or probe wake always runs with a teammate's trust" : "its runs get a teammate's trust (a teammate asked for it, or wrote in its thread)"
const shareFix = (tools: string[]) => `add ${tools.join(', ')} to sharedTools, which opens ${tools.length === 1 ? 'it' : 'them'} to every teammate's task.`
const ownJobFix = (wake: boolean) => `${wake ? 'make it a clock job' : 'set the job up again'} from your own DM with Kage`

export const NAMED_JOBS = 10
const lines = {
  jobStillRuns: (id: string) => `Job ${id} was not paused, so it still runs. Pause it with \`kage schedule pause ${id}\`.`,
  phonesDown: () => 'Your phone cannot reach Kage: the app on your computer stopped and did not start again after 5 tries. Open Kage on the computer.',
  yesLapsed: (step: string, place: string) => `You said yes to a step in ${place}, but that yes was not used and has now expired: “${step}”. If the step is still open, ask for it again there.`,
  holdsLifted: (kagelet: string, n: number) => n ? `Lifted ${n} deny ${n === 1 ? 'hold' : 'holds'} on ${kagelet}. It may ask about those steps again.` : `${kagelet} has no deny holds.`,
  emailHeld: (to: string[], reason: string, body: string) => `Held an email reply to ${to.join(', ')} (${reason}). Send it yourself if it is fine:\n${body}`,
  emailReplyFailed: (place: string, e: unknown) => `Email reply failed for ${place}: ${e}`,
  emailGivenUp: (tries: number, e: unknown, mail?: string) => `I could not read a mail after ${tries} tries (${cut(e)}), so I did nothing with it${mail ? `: ${mail}` : ''}. Ask for it again if you expected one.`,
  emailUntagged: (mail: string, name: string) => `A mail came to me alone: ${mail}. It was written without @${name} in its new text, so I did nothing and the sender does not know. To have me act, it needs @${name} in the text.`,
  whatsappHeld: (to: string, reason: string, text: string) => `Held a WhatsApp message to ${to} (${reason}). Send it yourself if it is fine:\n${text}`,
  githubOverCap: (perHour: number, latest: string) => `GitHub sent more than ${perHour} events this hour, so I am skipping them until the hour is up. Latest: ${latest}.`,
  githubCommentFailed: (thread: string, e: unknown) => `Kage could not post on ${thread} (${cut(e)}). The fix session's report is in kage logs.`,
  githubNoThread: (thread: string, url: string) => `A GitHub event for ${thread} could not open its thread here: ${url || 'no link'}`,
  githubNeedsPerson: (why: string, url: string) => `${why.replace(/\.$/, '')}. Kage did not approve it, so a person reviews it: ${url || 'no link'}`,
  githubSweepNeedsPerson: (found: string[]) => `Kage checked the open pull requests, and ${found.length} need a person:\n${found.slice(0, 10).map(f => `• ${f}`).join('\n')}${found.length > 10 ? `\n• and ${found.length - 10} more, each with a Kage policy check that says why` : ''}`,
  githubMergeRefused: (pr: string, why: string, url: string) => `Kage approved release ${pr} but could not merge it: ${why}. Merge it by hand: ${url || 'no link'}`,
  githubBadPolicy: (error: string) => `Kage approves nothing under a broken policy file until it is fixed: ${error}`,
  githubStillFailing: (prs: string[], e: unknown) => `GitHub kept failing for 15 minutes (${cut(e)}), so Kage has not approved ${prs.join(', ')}. The next push or finished check tries again.`,
  githubFixSpent: (login: string, tries: number) => `@${login} Kage tried ${tries} fixes and this pull request is still stuck, so Kage stopped. It needs you.`,
  githubNoAccess: (repo: string) => `GitHub refused Kage on ${repo} (403), so Kage cannot check its pull requests. On GitHub, open the Kage app's settings, give it access to that repo and accept any new permissions. A private repo on a free plan may also hide its branch rules.`,
  githubUnlisted: () => 'GitHub has not told Kage where its app is installed for an hour, so tags on GitHub wait. Kage keeps trying each tag for a day. If this lasts, check the app key in your settings and the clock of this computer.',
  githubFailed: (e: unknown) => `A GitHub event failed here (${cut(e)}). It runs again if Kage restarts within 10 minutes; otherwise redeliver it from the app's Advanced page on GitHub.`,
  meetingOverCap: (perHour: number, title: string) => `More than ${perHour} meeting transcripts came in this hour, so I am skipping them. Send "${title}" again after the hour is up.`,
  meetingNoThread: (title: string) => `Notes for the meeting "${title}" could not open a thread here. Send it again.`,
  meetingFailed: (e: unknown) => `A meeting transcript failed here (${cut(e)}). Send it again.`,
  smsOverCap: (perHour: number) => `More than ${perHour} texts came in this hour, so I am storing them without answering until the hour is up. Each one counts in its campaign report.`,
  smsAuthFailed: (code: string) => `The SMS provider refused Kage's credentials (code ${code}), so I paused the campaigns that were sending. Fix the keys in secrets.json, then resume each campaign.`,
  smsReportUnposted: (tries: number, report: string) => `A campaign report did not post in its thread after ${tries} tries, so I marked the campaign done and put the report here:\n${report}`,
  smsReplyBlocked: (place: string, known: boolean) => `A text reply to ${place} did not go out: ${known ? 'they asked for no more texts' : 'Kage does not know that number'}.`,
  whatsappSendFailed: (place: string, e: unknown) => `A WhatsApp message to ${place} did not go out (${cut(e)}). Send it yourself, or ask me again when WhatsApp is back.`,
  privateNote: (where: string, text: string) => `${where}: ${text}`,
  whatsappTakenOver: (where: string) => `I now answer new messages in ${where} as you, for an hour. To stop me, type in that chat yourself, or tag me there and say stop.`,
  whatsappEnded: (where: string, why: string) => `I stopped answering in ${where}: ${why}. To hand it over again, tag me there and ask me to take care of it.`,
  whatsappUnanswered: (where: string) => `Someone wrote in ${where} while my reply went out, and I do not answer there on my own. Read it yourself, or tag me there.`,
  whatsappStandInFailed: (where: string, e: unknown) => `I could not answer for you in ${where} (${cut(e)}), so they wait for a reply. Write to them yourself.`,
  callOver: (text: string) => `A call ended before I could say this:\n${text}`,
  smsReplyFailed: (place: string, code: string) => `A text reply to ${place} did not go out: the SMS provider said ${code}.`,
  afkP0: (who: string, where: string, note: string, callFailed: string | undefined) => `:rotating_light: P0 from ${who} in ${where}: ${note}\n${callFailed ? `Could not phone you (${callFailed}).` : 'Calling you now.'}`,
  afkHeld: (who: string, where: string, why: string, reply: string) => `Held a reply to ${who} in ${where} (${why}). Post it yourself if it is fine:\n${reply}`,
  afkReplied: (urgency: string, who: string, where: string, note: string, reply: string) => `${urgency === 'p0' || urgency === 'high' ? ':exclamation: ' : ''}Replied to ${who} in ${where}: ${note}\n> ${reply.replace(/\n/g, '\n> ')}`,
  agentLoopStopped: (agent: string, place: string, loop: string) => `I stopped answering agent \`${agent}\` in ${place}: ${loop}. Its posts are dropped while it is over the limit. A thread over the limit opens again when a person writes in it.`,
  slackDown: () => 'Slack has not reconnected for 6 minutes, so I may miss tags. I keep retrying. If it lasts, run `kage logs` on the Mac.',
  jobNeverRuns: (job: string, place: string, tools: string[], wake: boolean, share: boolean) => `Job ${job} in ${place} needs ${tools.join(', ')}, but ${teammateRuns(wake)}, which cannot use ${tools.join(', ')}, so it runs no turn and never will. To fix it, ${share ? shareFix(tools) : `${ownJobFix(wake)}, then run \`kage schedule rm ${job}\` to remove this one.`}`,
  jobsNeverRun: (jobs: DeadJob[]) => `${jobs.length} jobs run no turn and never will, because their runs get a teammate's trust, which cannot use the tools they need:\n${jobs.slice(0, NAMED_JOBS).map(j => `• Job ${j.job} in ${j.place} needs ${j.tools.join(', ')}. To fix it, ${j.share ? shareFix(j.tools) : `${ownJobFix(j.wake)}, then run \`kage schedule rm ${j.job}\` to remove this one.`}`).join('\n')}${jobs.length > NAMED_JOBS ? `\n• and ${jobs.length - NAMED_JOBS} more, in my next message` : ''}`,
  jobStepBlocked: (job: string, place: string, tools: string[], wake: boolean, share: boolean) => `Job ${job} in ${place} needs ${tools.join(', ')}, but ${teammateRuns(wake)}, which cannot use ${tools.join(', ')}, so its runs cannot do that step. To fix it, ${share ? shareFix(tools) : `${ownJobFix(wake)}.`}`,
  eventJobsPaused: (n: number) => `${n} event job${n === 1 ? ' is' : 's are'} paused because tripwires are off. Run \`kage config set tripwires.on true\` to turn ${n === 1 ? 'it' : 'them'} back on.`,
  jobsOverBudget: (spent: string, cap: string) => `Jobs are held: they spent ${spent} today, at the daily job budget of ${cap} (jobs.dailyUsd). They run again after midnight, or when you raise the budget. Probes keep checking, and nothing they find is lost.`,
  jobHookOff: (job: string) => `A webhook call for job ${job} could not run: job webhooks are off (tripwires.hookPort is 0, or tripwires.on is false). The call was dropped.`,
  cronImportBad: () => 'Could not read the cron jobs exported from the panes (crons-import.json.bad). Watchers may need setting up again.',
  settingsUnplaced: (unplaced: string) => `Kage moved its settings into config.json. It could not place these old lines, so they sit under "unknown": ${unplaced}. Tell me what each one is for, and I will help place it.`,
  settingsRejected: (reason: string) => `Kage did not apply your last settings change and keeps the last good ones: ${reason}`,
  updateNpmFailed: (code: string) => `Kage pulled new code, but \`npm ci\` failed, so it stays on the code it runs. Run \`npm ci\` in ${code}, then \`kage restart\`.`,
  releaseHeld: (sha: string, why: string) => `Kage did not release ${sha.slice(0, 7)}, which ran 24 hours on this hub: ${why}. It checks again every hour.`,
  releaseStopped: (skip: string) => `Kage's release stopped part way: ${skip}.`,
  released: (version: string | undefined, url: string | undefined) => `Released Kage v${version}. <${url}|Release notes>`,
  followEnded: (where: string, why: string) => `I stopped carrying on the conversation in ${where}: ${why}. Say so if I should go on.`,
  followHeld: (where: string, why: string, text: string) => `I did not post this as you in ${where} (${why}). Send it yourself if it is fine:\n${text}`,
  followMissed: (where: string) => `A message in ${where}, where I carry on for you, reached no session, so nobody answered it.`,
  noticeRefused: (where: string, text: string) => `Slack did not take this note for ${where}: ${text}`,
  followNote: (where: string, text: string) => `In ${where}, where I carry on for you: ${text}`,
  jobEnded: (job: string, place: string, day: string) => `Job ${job} in ${place} reached its end date (${day}), so it will not run again.`,
  jobsMissed: (jobs: string[], hours: number) => `Kage was off or busy for more than ${hours} hours, so ${jobs.length === 1 ? 'this job' : 'these jobs'} missed a run: ${jobs.join(', ')}. ${jobs.length === 1 ? 'It runs' : 'They run'} again at the next set time. To run one now, use \`kage schedule run <job>\`.`,
  appCheckFailed: (job: string, place: string) => `Job ${job} could not start in ${place} after 3 tries, so its result is missing. Run \`kage schedule run ${job}\` to try again.`,
  kageletBroken: (name: string, why: string) => `Kagelet ${name} does not run: ${why}. Fix its file, or run \`kage kagelet archive ${name}\`.`,
  onceCut: (job: string, place: string) => `The one-time job ${job} in ${place} was cut off, so it may not have finished. Look there, and set it again if you still need it.`,
  runLost: (job: string, place: string) => `Job ${job} in ${place} missed a run: Claude could not be reached for 12 hours. It runs again at its next time.`,
  handedResult: (name: string, place: string, result: string) => `The ${name} kagelet finished for ${place}:\n${result}`,
  draftWarned: (name: string, place: string, body: string) => `The ${name} kagelet's draft for ${place}:\n${body}`,
  handedAlone: (name: string, body: string) => `The ${name} kagelet's handed work ended, and no chat waits for it:${body}`,
  limitsUnread: (why: string) => `I ${why}. Repair the file. Kage tries handed work again for an hour.`,
  resultUntold: (name: string, tries: number) => `The ${name} kagelet finished, but ${tries} turns ended before its chat had the result. It is on the waiting list.`,
  nothingSent: (place: string, wrote: string, afterRestart: boolean) => `${place}: I finished and sent nothing there${afterRestart ? ' since the restart' : ''}.${wrote.trim() && ` I wrote:\n${wrote.trim().slice(0, 1500)}`}`,
  turnUnfinished: (place: string, line: string) => `${place}: ${line}`,
  turnQuiet: (place: string, span: string, inThread: boolean) => `${place}: no progress for ${span}, so a run there may be stuck. ${inThread ? 'I said so in its thread. To end it, tag me there with `stop now`.' : 'To stop it, run `kage top`, pick it and press x.'}`,
  messagesLost: (lines: string[], count: number) => [
    `I did not act on ${count} message${count === 1 ? '' : 's'} I had heard. Ask me again if you still want it done.`,
    ...lines.map(l => `• ${l}`),
    ...count > lines.length ? [`• and ${count - lines.length} more`] : [],
  ].join('\n'),
  missedMessages: (links: string[], count: number, more: boolean) => [
    count ? `I was not connected and did not act on ${count} message${count === 1 ? '' : 's'} for me. Send ${count === 1 ? 'it' : 'them'} again if still wanted.` : 'I was not connected and could not read everything sent to me.',
    ...links.map(l => `• ${l}`),
    ...count > links.length && links.length ? [`• and ${count - links.length} more`] : [],
    ...count && more ? ['There may be more that I could not read.'] : [],
  ].join('\n'),
  whatsappMissed: (items: { hours: number; text: string }[], more: boolean) => [
    items.length ? `WhatsApp reached me late, so I did not act on ${items.length} message${items.length === 1 ? '' : 's'} of yours. Send ${items.length === 1 ? 'it' : 'them'} again if still wanted.` : 'I was not connected to WhatsApp and could not read everything you sent.',
    ...items.slice(0, 20).map(i => `• ${i.hours} h ago: ${i.text}`),
    ...items.length > 20 ? [`• and ${items.length - 20} more`] : [],
    ...items.length && more ? ['There may be more that I could not read.'] : [],
  ].join('\n'),
  whatsappReadBlocked: () => 'I could not read WhatsApp for tags the webhook may have missed, several checks in a row. Run `docker logs kage-waha` to see why. I will not say this again until it has worked.',
  catchUpBlocked: (what: string, code: string) => `I could not look for ${what} sent while I was not connected: Slack said ${code}. Fix it with \`kage slack upgrade\` or \`kage slack save\`. I will not say this again until it has worked.`,
  signInAgain: (connectors: string[], jobs: number) => `Please sign in to ${connectors.join(', ')} again (claude.ai, Settings, Connectors, or /mcp in Claude Code). ${jobs === 1 ? '1 job waits for it, and goes on by itself once it is back' : `${jobs} jobs wait for it, and go on by themselves once it is back`}.`,
  watchBlind: (watch: string, ms: number) => `A watch has seen nothing for ${Math.round(ms / 3600_000)} hours, and I could not repair it: “${oneLine(watch.split(/(?<=[.!?])\s|\n/)[0]!).slice(0, 120)}”. Tell me here to look at it with you.`,
  limitLost: (lost: string[]) => `After the usage limit, ${lost.length} held message${lost.length === 1 ? '' : 's'} could not be resumed: ${lost.join(', ')}. Ask again in ${lost.length === 1 ? 'its thread' : 'their threads'}.`,
}

const RECENT = 100
const said = new Map<string, string>()

function remember(id: string, text: string): string {
  said.delete(text)
  said.set(text, id)
  if (said.size > RECENT) said.delete(said.keys().next().value!)
  return text
}

export const ownerLines = Object.fromEntries(Object.entries(lines).map(([id, line]) =>
  [id, (...a: never[]) => remember(id, (line as (...a: never[]) => string)(...a))])) as typeof lines

export type NoticeKind = 'incident' | 'setup' | 'update' | 'result' | 'notice'
const BUILT_ELSEWHERE = { startFailed: 'incident', failuresRepeat: 'incident', doctorFailing: 'setup', doctorRecovered: 'update', dailyRoundup: 'notice', weeklyRetro: 'notice', probeFailing: 'incident', probeRefused: 'incident', watchDone: 'result', whatsappDown: 'incident', whatsappBack: 'update', scopesMissing: 'setup', updated: 'update', diskLow: 'incident' } as const satisfies Record<string, NoticeKind>
type NoticeId = keyof typeof lines | keyof typeof BUILT_ELSEWHERE

const KINDS: Record<NoticeId, NoticeKind> = {
  ...BUILT_ELSEWHERE,
  phonesDown: 'incident', yesLapsed: 'notice', holdsLifted: 'result', emailHeld: 'notice', emailReplyFailed: 'incident', emailGivenUp: 'incident', emailUntagged: 'notice', whatsappHeld: 'notice',
  githubOverCap: 'notice', githubCommentFailed: 'incident', githubNoThread: 'incident', githubNeedsPerson: 'notice', githubSweepNeedsPerson: 'notice',
  githubMergeRefused: 'incident', githubBadPolicy: 'setup', githubStillFailing: 'incident', githubFixSpent: 'notice', githubFailed: 'incident', githubUnlisted: 'incident',
  meetingOverCap: 'notice', meetingNoThread: 'incident', meetingFailed: 'incident',
  smsOverCap: 'notice', smsAuthFailed: 'setup', smsReportUnposted: 'incident', smsReplyFailed: 'incident', smsReplyBlocked: 'incident', whatsappSendFailed: 'incident', whatsappStandInFailed: 'incident', whatsappTakenOver: 'notice', whatsappEnded: 'incident', whatsappUnanswered: 'incident', privateNote: 'notice', callOver: 'result', githubNoAccess: 'setup',
  afkP0: 'incident', afkHeld: 'notice', afkReplied: 'result', agentLoopStopped: 'incident', slackDown: 'incident',
  eventJobsPaused: 'setup', jobStillRuns: 'incident', jobsOverBudget: 'notice', jobHookOff: 'setup', cronImportBad: 'setup', settingsUnplaced: 'setup', settingsRejected: 'setup',
  updateNpmFailed: 'setup', releaseHeld: 'update', releaseStopped: 'incident', released: 'update', limitLost: 'incident', turnUnfinished: 'incident', nothingSent: 'notice', handedResult: 'result', resultUntold: 'incident', draftWarned: 'incident', handedAlone: 'result', limitsUnread: 'setup', watchBlind: 'incident', signInAgain: 'setup', onceCut: 'incident', jobsMissed: 'incident', messagesLost: 'incident', appCheckFailed: 'incident', kageletBroken: 'setup', runLost: 'incident', jobEnded: 'result', turnQuiet: 'incident', jobNeverRuns: 'setup', jobsNeverRun: 'setup', jobStepBlocked: 'setup', missedMessages: 'incident', catchUpBlocked: 'setup', whatsappMissed: 'incident', whatsappReadBlocked: 'setup',
  followEnded: 'result', followHeld: 'notice', followMissed: 'incident', followNote: 'notice', noticeRefused: 'incident',
}

export type Reach = 'now' | 'roundup' | 'log'
const REACH: Partial<Record<NoticeId, Reach>> = {
  failuresRepeat: 'log', doctorRecovered: 'log', whatsappBack: 'log',
  githubNeedsPerson: 'roundup', githubSweepNeedsPerson: 'roundup', githubOverCap: 'roundup', githubStillFailing: 'roundup', released: 'roundup', releaseHeld: 'roundup', updated: 'roundup',
  probeFailing: 'log', watchDone: 'roundup', jobEnded: 'roundup', runLost: 'roundup', jobsMissed: 'roundup', weeklyRetro: 'roundup',
}
export const reachOf = (text: string): Reach => REACH[said.get(text) as NoticeId] ?? 'now'

export const ownerNotice = (id: keyof typeof BUILT_ELSEWHERE, text: string) => remember(id, text)
export const noticeOf = (text: string) => said.get(text) ?? 'other'
export const noticeKind = (text: string): NoticeKind => KINDS[said.get(text) as NoticeId] ?? 'notice'
const URGENT_MARK = ':exclamation: '
const PERSON_WAITING = ['afkHeld', 'emailHeld', 'whatsappHeld', 'followHeld']
export const parkable = (text: string): boolean => {
  const id = said.get(text) as NoticeId
  const k = KINDS[id]
  return (k === 'notice' || k === 'result') && !PERSON_WAITING.includes(id) && !text.startsWith(URGENT_MARK)
}
