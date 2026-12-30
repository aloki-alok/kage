import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { noticeKind, noticeOf, ownerLines as L, ownerNotice, parkable, reachOf, type NoticeKind, type Reach } from '../messages.ts'
import { startFailedNote } from '../sessions.ts'

type Pinned = [say: () => string, text: string, kind: NoticeKind, reach: Reach, parks: boolean]

const cases: Pinned[] = [
  [() => L.emailHeld(['a@x.test', 'b@x.test'], 'outside domain', 'hi\nthere'), 'Held an email reply to a@x.test, b@x.test (outside domain). Send it yourself if it is fine:\nhi\nthere', 'notice', 'now', false],
  [() => L.emailReplyFailed('#ops', new Error('boom')), 'Email reply failed for #ops: Error: boom', 'incident', 'now', false],
  [() => L.emailGivenUp(50, new Error('S3 timed out')), 'I could not read a mail after 50 tries (Error: S3 timed out), so I did nothing with it. Ask for it again if you expected one.', 'incident', 'now', false],
  [() => L.emailGivenUp(50, 'no DNS', 'sam@x.test, "Hi"'), 'I could not read a mail after 50 tries (no DNS), so I did nothing with it: sam@x.test, "Hi". Ask for it again if you expected one.', 'incident', 'now', false],
  [() => L.mailboxDown(5, new Error('offline')), 'I have not been able to read my mailbox for about 5 minutes (Error: offline), so mail to me gets no answer. I keep trying, and `kage status` shows when it works again.', 'incident', 'now', false],
  [() => L.googleSignedOut('Sign in to Google again.'), 'I cannot read your Google mail or calendar. Sign in to Google again.', 'setup', 'now', false],
  [() => L.emailUntagged('sam@x.test, "Hi"', 'kage'), 'A mail came to me alone: sam@x.test, "Hi". It was written without @kage in its new text, so I did nothing and the sender does not know. To have me act, it needs @kage in the text.', 'notice', 'now', true],
  [() => L.whatsappHeld('15550001', 'secret', 'msg'), 'Held a WhatsApp message to 15550001 (secret). Send it yourself if it is fine:\nmsg', 'notice', 'now', false],
  [() => L.githubOverCap(30, 'repo#1'), 'GitHub sent more than 30 events this hour, so I am skipping them until the hour is up. Latest: repo#1.', 'notice', 'roundup', true],
  [() => L.githubNoThread('repo#2', ''), 'A GitHub event for repo#2 could not open its thread here: no link', 'incident', 'now', false],
  [() => L.githubNoThread('repo#2', 'https://x.test/2'), 'A GitHub event for repo#2 could not open its thread here: https://x.test/2', 'incident', 'now', false],
  [() => L.githubNeedsPerson('acme/app#7 touches high-risk paths: a/payments/b.py', 'https://gh/pr'), 'acme/app#7 touches high-risk paths: a/payments/b.py. Kage did not approve it, so a person reviews it: https://gh/pr', 'notice', 'roundup', true],
  [() => L.githubNeedsPerson('acme/app#7: eve pushed to fix/a, and is not in people.', 'https://gh/pr'), 'acme/app#7: eve pushed to fix/a, and is not in people. Kage did not approve it, so a person reviews it: https://gh/pr', 'notice', 'roundup', true],
  [() => L.githubSweepNeedsPerson(['acme/app#7: It is big. https://gh/7']), 'Kage checked the open pull requests, and 1 need a person:\n• acme/app#7: It is big. https://gh/7', 'notice', 'roundup', true],
  [() => L.githubMergeRefused('acme/app#7', '405 Pull Request is not mergeable', 'https://gh/pr'), 'Kage approved release acme/app#7 but could not merge it: 405 Pull Request is not mergeable. Merge it by hand: https://gh/pr', 'incident', 'now', false],
  [() => L.githubCommentFailed('acme/app#7', 'Error: no installation'), 'Kage could not post on acme/app#7 (Error: no installation). The fix session\'s report is in kage logs.', 'incident', 'now', false],
  [() => L.githubFixSpent('alok', 3), '@alok Kage tried 3 fixes and this pull request is still stuck, so Kage stopped. It needs you.', 'notice', 'now', true],
  [() => L.githubBadPolicy('acme/policies kage-approve.json is not valid JSON'), 'Kage approves nothing under a broken policy file until it is fixed: acme/policies kage-approve.json is not valid JSON', 'setup', 'now', false],
  [() => L.githubStillFailing(['acme/app#7', 'acme/web#3'], 'Error: GitHub answered 502 to POST /repos/acme/app/pulls/7/reviews'), 'GitHub kept failing for 15 minutes (Error: GitHub answered 502 to POST /repos/acme/app/pulls/7/reviews), so Kage has not approved acme/app#7, acme/web#3. The next push or finished check tries again.', 'incident', 'roundup', false],
  [() => L.githubUnlisted(), 'GitHub has not told Kage where its app is installed for an hour, so tags on GitHub wait. Kage keeps trying each tag for a day. If this lasts, check the app key in your settings and the clock of this computer.', 'incident', 'now', false],
  [() => L.githubFailed('x'.repeat(130)), `A GitHub event failed here (${'x'.repeat(120)}). It runs again if Kage restarts within 10 minutes; otherwise redeliver it from the app's Advanced page on GitHub.`, 'incident', 'now', false],
  [() => L.githubNoAccess('acme/app'), "GitHub refused Kage on acme/app (403), so Kage cannot check its pull requests. On GitHub, open the Kage app's settings, give it access to that repo and accept any new permissions. A private repo on a free plan may also hide its branch rules.", 'setup', 'now', false],
  [() => L.smsReplyBlocked('the contact', true), 'A text reply to the contact did not go out: they asked for no more texts.', 'incident', 'now', false],
  [() => L.smsReplyBlocked('the contact', false), 'A text reply to the contact did not go out: Kage does not know that number.', 'incident', 'now', false],
  [() => L.whatsappSendFailed('a WhatsApp chat', new Error('500')), 'A WhatsApp message to a WhatsApp chat did not go out (Error: 500). Send it yourself, or ask me again when WhatsApp is back.', 'incident', 'now', false],
  [() => L.privateNote('the WhatsApp chat "Sam"', 'They paid 120.'), 'the WhatsApp chat "Sam": They paid 120.', 'notice', 'now', true],
  [() => L.whatsappEnded('a WhatsApp chat', 'you said stop'), 'I stopped answering in a WhatsApp chat: you said stop. To hand it over again, tag me there and ask me to take care of it.', 'incident', 'now', false],
  [() => L.whatsappUnanswered('a WhatsApp chat'), 'Someone wrote in a WhatsApp chat while my reply went out, and I do not answer there on my own. Read it yourself, or tag me there.', 'incident', 'now', false],
  [() => L.whatsappTakenOver('a WhatsApp chat'), 'I now answer new messages in a WhatsApp chat as you, for an hour. To stop me, type in that chat yourself, or tag me there and say stop.', 'notice', 'now', true],
  [() => L.whatsappStandInFailed('a WhatsApp chat', new Error('claude exited 1')), 'I could not answer for you in a WhatsApp chat (Error: claude exited 1), so they wait for a reply. Write to them yourself.', 'incident', 'now', false],
  [() => L.nothingSent('email thread ab12', 'Friday works.', false), 'email thread ab12: I finished and sent nothing there. I wrote:\nFriday works.', 'notice', 'now', true],
  [() => L.callOver('It ships Monday.'), 'A call ended before I could say this:\nIt ships Monday.', 'result', 'now', true],
  [() => L.meetingOverCap(5, 'Standup'), 'More than 5 meeting transcripts came in this hour, so I am skipping them. Send "Standup" again after the hour is up.', 'notice', 'now', true],
  [() => L.meetingNoThread('Standup'), 'Notes for the meeting "Standup" could not open a thread here. Send it again.', 'incident', 'now', false],
  [() => L.meetingFailed(new Error('bad')), 'A meeting transcript failed here (Error: bad). Send it again.', 'incident', 'now', false],
  [() => L.afkP0('Priya', '#ops', 'db down', undefined), ':rotating_light: P0 from Priya in #ops: db down\nCalling you now.', 'incident', 'now', false],
  [() => L.afkP0('Priya', '#ops', 'db down', 'no connectors.call.command'), ':rotating_light: P0 from Priya in #ops: db down\nCould not phone you (no connectors.call.command).', 'incident', 'now', false],
  [() => L.afkHeld('Priya', '#ops', 'looks like a key or secret', 'k=1'), 'Held a reply to Priya in #ops (looks like a key or secret). Post it yourself if it is fine:\nk=1', 'notice', 'now', false],
  [() => L.afkReplied('high', 'Priya', '#ops', 'asked', 'a\nb'), ':exclamation: Replied to Priya in #ops: asked\n> a\n> b', 'result', 'now', false],
  [() => L.afkReplied('p0', 'P', 'w', 'n', 'r'), ':exclamation: Replied to P in w: n\n> r', 'result', 'now', false],
  [() => L.afkReplied('low', 'P', 'w', 'n', 'r'), 'Replied to P in w: n\n> r', 'result', 'now', true],
  [() => L.agentLoopStopped('ATEST1', '#dev', '20 turns a minute'), 'I stopped answering agent `ATEST1` in #dev: 20 turns a minute. Its posts are dropped while it is over the limit. A thread over the limit opens again when a person writes in it.', 'incident', 'now', false],
  [() => L.slackDown(), 'Slack has not reconnected for 6 minutes, so I may miss tags. I keep retrying. If it lasts, run `kage logs` on the Mac.', 'incident', 'now', false],
  [() => L.jobStillRuns('ab12'), 'Job ab12 was not paused, so it still runs. Pause it with `kage schedule pause ab12`.', 'incident', 'now', false],
  [() => L.eventJobsPaused(1), '1 event job is paused because tripwires are off. Run `kage config set tripwires.on true` to turn it back on.', 'setup', 'now', false],
  [() => L.eventJobsPaused(3), '3 event jobs are paused because tripwires are off. Run `kage config set tripwires.on true` to turn them back on.', 'setup', 'now', false],
  [() => L.jobsOverBudget('$5.20', '$5.00'), 'Jobs are held: they spent $5.20 today, at the daily job budget of $5.00 (jobs.dailyUsd). They run again after midnight, or when you raise the budget. Probes keep checking, and nothing they find is lost.', 'notice', 'now', true],
  [() => L.jobHookOff('deploy-watch'), 'A webhook call for job deploy-watch could not run: job webhooks are off (tripwires.hookPort is 0, or tripwires.on is false). The call was dropped.', 'setup', 'now', false],
  [() => L.phonesDown(), 'Your phone cannot reach Kage: the app on your computer stopped and did not start again after 5 tries. Open Kage on the computer.', 'incident', 'now', false],
  [() => L.yesLapsed('make deploy', '#test'), 'You said yes to a step in #test, but that yes was not used and has now expired: “make deploy”. If the step is still open, ask for it again there.', 'notice', 'now', true],
  [() => L.holdsLifted('ops', 2), 'Lifted 2 deny holds on ops. It may ask about those steps again.', 'result', 'now', true],
  [() => L.holdsLifted('ops', 1), 'Lifted 1 deny hold on ops. It may ask about those steps again.', 'result', 'now', true],
  [() => L.holdsLifted('ops', 0), 'ops has no deny holds.', 'result', 'now', true],
  [() => L.cronImportBad(), 'Could not read the cron jobs exported from the panes (crons-import.json.bad). Watchers may need setting up again.', 'setup', 'now', false],
  [() => L.settingsUnplaced('FOO, BAR'), 'Kage moved its settings into config.json. It could not place these old lines, so they sit under "unknown": FOO, BAR. Tell me what each one is for, and I will help place it.', 'setup', 'now', false],
  [() => L.settingsRejected('people.trusted: bad id'), 'Kage did not apply your last settings change and keeps the last good ones: people.trusted: bad id', 'setup', 'now', false],
  [() => L.updateNpmFailed('/opt/kage'), 'Kage pulled new code, but `npm ci` failed, so it stays on the code it runs. Run `npm ci` in /opt/kage, then `kage restart`.', 'setup', 'now', false],
  [() => L.releaseHeld('abcdef1234', 'ci.yml on abcdef1 is not green (completed failure)'), 'Kage did not release abcdef1, which ran 24 hours on this hub: ci.yml on abcdef1 is not green (completed failure). It checks again every hour.', 'update', 'roundup', false],
  [() => L.scriptRead('Watch the queue. Then say what changed.', 'It counts\nrows.'), 'I read an edited script and let its check run again: “Watch the queue.”. It counts rows.', 'notice', 'roundup', true],
  [() => L.scriptAsk('Watch the queue. Then say what changed.', 'It now emails people.'), 'A check stopped because its script was edited: “Watch the queue.”. It now emails people. Tell me here to let it run or to remove the check.', 'setup', 'now', false],
  [() => L.watchBlind('Watch the queue. Then say what changed.', 6 * 3600_000), 'A watch has seen nothing for 6 hours, and I could not repair it: “Watch the queue.”. Tell me here to look at it with you.', 'incident', 'now', false],
  [() => L.signInAgain(['posthog'], 2), 'Please sign in to posthog again (claude.ai, Settings, Connectors, or /mcp in Claude Code). 2 jobs wait for it, and go on by themselves once it is back.', 'setup', 'now', false],
  [() => L.signInAgain(['posthog', 'gmail'], 1), 'Please sign in to posthog, gmail again (claude.ai, Settings, Connectors, or /mcp in Claude Code). 1 job waits for it, and goes on by itself once it is back.', 'setup', 'now', false],
  [() => L.releaseStopped('tag exists'), "Kage's release stopped part way: tag exists.", 'incident', 'now', false],
  [() => L.released('0.4.4', 'https://x.test/r'), 'Released Kage v0.4.4. <https://x.test/r|Release notes>', 'update', 'roundup', false],
  [() => L.jobEnded('a1', '#ops', '2026-12-17'), 'Job a1 in #ops reached its end date (2026-12-17), so it will not run again.', 'result', 'roundup', true],
  [() => L.turnQuiet('#ops', '30 minutes', true), '#ops: no progress for 30 minutes, so a run there may be stuck. I said so in its thread. To end it, tag me there with `stop now`.', 'incident', 'now', false],
  [() => L.turnQuiet('#ops', '2 hours', false), '#ops: no progress for 2 hours, so a run there may be stuck. To stop it, run `kage top`, pick it and press x.', 'incident', 'now', false],
  [() => L.messagesLost(['a Slack message in #a'], 1), 'I did not act on 1 message I had heard. Ask me again if you still want it done.\n• a Slack message in #a', 'incident', 'now', false],
  [() => L.messagesLost(['one', 'two'], 5), 'I did not act on 5 messages I had heard. Ask me again if you still want it done.\n• one\n• two\n• and 3 more', 'incident', 'now', false],
  [() => L.onceCut('ab12', '#a'), 'The one-time job ab12 in #a was cut off, so it may not have finished. Look there, and set it again if you still need it.', 'incident', 'now', false],
  [() => L.jobsMissed(['a1 in #ops'], 12), 'Kage was off or busy for more than 12 hours, so this job missed a run: a1 in #ops. It runs again at the next set time. To run one now, use `kage schedule run <job>`.', 'incident', 'roundup', false],
  [() => L.appCheckFailed('a1', 'the app'), 'Job a1 could not start in the app after 3 tries, so its result is missing. Run `kage schedule run a1` to try again.', 'incident', 'now', false],
  [() => L.kageletBroken('deploys', 'bad minute: x'), 'Kagelet deploys does not run: bad minute: x. Fix its file, or run `kage kagelet archive deploys`.', 'setup', 'now', false],
  [() => L.runLost('ab12', '#a'), 'Job ab12 in #a missed a run: Claude could not be reached for 12 hours. It runs again at its next time.', 'incident', 'roundup', false],
  [() => L.turnUnfinished('#a', 'I did not finish this.'), '#a: I did not finish this.', 'incident', 'now', false],
  [() => L.limitLost(['#a']), 'After the usage limit, 1 held message could not be resumed: #a. Ask again in its thread.', 'incident', 'now', false],
  [() => L.limitLost(['#a', '#b']), 'After the usage limit, 2 held messages could not be resumed: #a, #b. Ask again in their threads.', 'incident', 'now', false],
  [() => L.missedMessages(['https://x.test/1'], 1, false), 'I was not connected and did not act on 1 message for me. Send it again if still wanted.\n• https://x.test/1', 'incident', 'now', false],
  [() => L.missedMessages(['https://x.test/1'], 3, true), 'I was not connected and did not act on 3 messages for me. Send them again if still wanted.\n• https://x.test/1\n• and 2 more\nThere may be more that I could not read.', 'incident', 'now', false],
  [() => L.missedMessages([], 0, true), 'I was not connected and could not read everything sent to me.', 'incident', 'now', false],
  [() => L.catchUpBlocked('tags of me', 'missing_scope'), 'I could not look for tags of me sent while I was not connected: Slack said missing_scope. Fix it with `kage slack upgrade` or `kage slack save`. I will not say this again until it has worked.', 'setup', 'now', false],
  [() => L.whatsappMissed([{ hours: 7, text: 'book it' }], false), 'WhatsApp reached me late, so I did not act on 1 message of yours. Send it again if still wanted.\n• 7 h ago: book it', 'incident', 'now', false],
  [() => L.whatsappMissed(Array.from({ length: 21 }, () => ({ hours: 2, text: 'a' })), true), `WhatsApp reached me late, so I did not act on 21 messages of yours. Send them again if still wanted.\n${'• 2 h ago: a\n'.repeat(20)}• and 1 more\nThere may be more that I could not read.`, 'incident', 'now', false],
  [() => L.whatsappReadBlocked(), 'I could not read WhatsApp for tags the webhook may have missed, several checks in a row. Run `docker logs kage-waha` to see why. I will not say this again until it has worked.', 'setup', 'now', false],
  [() => L.whatsappMissed([], true), 'I was not connected to WhatsApp and could not read everything you sent.', 'incident', 'now', false],
  [() => L.smsOverCap(30), 'More than 30 texts came in this hour, so I am storing them without answering until the hour is up. Each one counts in its campaign report.', 'notice', 'now', true],
  [() => L.smsAuthFailed('20003'), "The SMS provider refused Kage's credentials (code 20003), so I paused the campaigns that were sending. Fix the keys in secrets.json, then resume each campaign.", 'setup', 'now', false],
  [() => L.smsReportUnposted(3, 'promo: done'), 'A campaign report did not post in its thread after 3 tries, so I marked the campaign done and put the report here:\npromo: done', 'incident', 'now', false],
  [() => L.followEnded('#ops', 'you wrote there yourself'), 'I stopped carrying on the conversation in #ops: you wrote there yourself. Say so if I should go on.', 'result', 'now', true],
  [() => L.followHeld('#ops', 'a price', 'It costs 5.'), 'I did not post this as you in #ops (a price). Send it yourself if it is fine:\nIt costs 5.', 'notice', 'now', false],
  [() => L.followMissed('#ops'), 'A message in #ops, where I carry on for you, reached no session, so nobody answered it.', 'incident', 'now', false],
  [() => L.followNote('a thread in #test', 'Paused.'), 'In a thread in #test, where I carry on for you: Paused.', 'notice', 'now', true],
  [() => L.noticeRefused('#test', 'Paused.'), 'Slack did not take this note for #test: Paused.', 'incident', 'now', false],
  [() => L.jobNeverRuns('a1b2', '#ops', ['mcp__x__y'], false, false), 'Job a1b2 in #ops needs mcp__x__y, but its runs get a teammate\'s trust (a teammate asked for it, or wrote in its thread), which cannot use mcp__x__y, so it runs no turn and never will. To fix it, set the job up again from your own DM with Kage, then run `kage schedule rm a1b2` to remove this one.', 'setup', 'now', false],
  [() => L.jobNeverRuns('a1b2', '#ops', ['mcp__x__y'], true, false), 'Job a1b2 in #ops needs mcp__x__y, but an event, watch or probe wake always runs with a teammate\'s trust, which cannot use mcp__x__y, so it runs no turn and never will. To fix it, make it a clock job from your own DM with Kage, then run `kage schedule rm a1b2` to remove this one.', 'setup', 'now', false],
  [() => L.jobNeverRuns('a1b2', '#ops', ['mcp__x__y'], false, true), 'Job a1b2 in #ops needs mcp__x__y, but its runs get a teammate\'s trust (a teammate asked for it, or wrote in its thread), which cannot use mcp__x__y, so it runs no turn and never will. To fix it, add mcp__x__y to sharedTools, which opens it to every teammate\'s task.', 'setup', 'now', false],
  [() => L.jobsNeverRun([{ job: 'a1', place: '#ops', tools: ['mcp__x__y', 'mcp__x__z'], wake: false, share: true }]), '1 jobs run no turn and never will, because their runs get a teammate\'s trust, which cannot use the tools they need:\n• Job a1 in #ops needs mcp__x__y, mcp__x__z. To fix it, add mcp__x__y, mcp__x__z to sharedTools, which opens them to every teammate\'s task.', 'setup', 'now', false],
  [() => L.jobStepBlocked('a1b2', '#ops', ['mcp__x__y'], false, false), 'Job a1b2 in #ops needs mcp__x__y, but its runs get a teammate\'s trust (a teammate asked for it, or wrote in its thread), which cannot use mcp__x__y, so its runs cannot do that step. To fix it, set the job up again from your own DM with Kage.', 'setup', 'now', false],
  [() => L.handedResult('fude', '#ops', 'two replies'), 'The fude kagelet finished for #ops:\ntwo replies', 'result', 'now', true],
  [() => L.draftWarned('fude', '#ops', 'Draft check: a date'), 'The fude kagelet\'s draft for #ops:\nDraft check: a date', 'incident', 'now', false],
  [() => L.handedAlone('fude', '\n> Dear customer'), 'The fude kagelet\'s handed work ended, and no chat waits for it:\n> Dear customer', 'result', 'now', true],
  [() => L.limitsUnread('cannot read settings.json: it is not valid JSON'), 'I cannot read settings.json: it is not valid JSON. Repair the file. Kage tries handed work again for an hour.', 'setup', 'now', false],
  [() => L.resultUntold('fude', 3), 'The fude kagelet finished, but 3 turns ended before its chat had the result. It is on the waiting list.', 'incident', 'now', false],
  [() => L.smsReplyFailed('SMS contact 7', '21610'), 'A text reply to SMS contact 7 did not go out: the SMS provider said 21610.', 'incident', 'now', false],
]

const builtElsewhere: Record<Parameters<typeof ownerNotice>[0], [kind: NoticeKind, reach: Reach, parks: boolean]> = {
  startFailed: ['incident', 'now', false],
  failuresRepeat: ['incident', 'log', false],
  doctorFailing: ['setup', 'now', false],
  doctorRecovered: ['update', 'log', false],
  dailyRoundup: ['notice', 'now', true],
  weeklyRetro: ['notice', 'roundup', true],
  probeFailing: ['incident', 'log', false],
  probeRefused: ['incident', 'now', false],
  watchDone: ['result', 'roundup', true],
  whatsappDown: ['incident', 'now', false],
  whatsappBack: ['update', 'log', false],
  scopesMissing: ['setup', 'now', false],
  updated: ['update', 'roundup', false],
  diskLow: ['incident', 'now', false],
}

const factsOf = (text: string) => [noticeKind(text), reachOf(text), parkable(text)]

test('each owner line reads exactly as the line it replaced, with its kind, its reach and whether a person is waiting', () => {
  for (const [say, want, ...facts] of cases) {
    const got = say()
    assert.equal(got, want)
    assert.equal(noticeOf(got), /L\.(\w+)/.exec(String(say))?.[1], want)
    assert.deepEqual(factsOf(got), facts, want)
  }
})

test('each line built elsewhere keeps its kind, its reach and whether a person is waiting', () => {
  for (const [id, facts] of Object.entries(builtElsewhere)) {
    assert.deepEqual(factsOf(ownerNotice(id as keyof typeof builtElsewhere, `pinned ${id}`)), facts, id)
  }
})

test('a line the catalog wrote is known by its id, so a post of it counts under that id; any other text is other (#242)', () => {
  assert.equal(noticeOf(L.slackDown()), 'slackDown')
  assert.equal(noticeOf(L.eventJobsPaused(4)), 'eventJobsPaused')
  assert.equal(noticeOf('a line no catalog entry wrote'), 'other')
})

test('every owner line has a case above', () => {
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8')
  assert.deepEqual(Object.keys(L).filter(k => !src.includes(`L.${k}(`)), [])
})

test('each owner line says what kind of alert it is, so the app can sort it without a task id (#838)', () => {
  assert.equal(noticeKind(L.slackDown()), 'incident')
  assert.equal(noticeKind(L.settingsRejected('bad json')), 'setup')
  assert.equal(noticeKind(L.released('1.0.0', 'https://x.test/r')), 'update')
  assert.equal(noticeKind(L.afkReplied('low', 'Sam', '#ops', 'asked for the deck', 'here it is')), 'result')
  assert.equal(noticeKind(L.emailHeld(['a@x.test'], 'outside domain', 'hi')), 'notice')
  assert.equal(noticeKind('a line no catalog entry wrote'), 'notice')
})

test('a line built outside the catalog is named where it is made: a failed start is an incident, an update an update, a doctor failure a setup problem', () => {
  assert.equal(noticeKind(startFailedNote('#ops', 'spawn claude ENOENT')), 'incident')
  assert.equal(noticeKind(ownerNotice('updated', 'Updated Kage from a to b.')), 'update')
  assert.equal(noticeKind(ownerNotice('doctorFailing', 'FAIL  slack token')), 'setup')
  assert.equal(noticeKind(ownerNotice('scopesMissing', 'Slack scopes missing')), 'setup')
  assert.equal(noticeKind(ownerNotice('failuresRepeat', 'mail poll failed 3 times')), 'incident')
})

test('a notice reaches the owner at once unless the table says it can wait or only be logged', () => {
  assert.equal(reachOf(L.smsAuthFailed('401')), 'now')
  assert.equal(reachOf(L.afkP0('Sam', '#ops', 'db down', undefined)), 'now')
  assert.equal(reachOf(L.githubNeedsPerson('acme/app#7: big', 'https://gh/7')), 'roundup')
  assert.equal(reachOf(ownerNotice('whatsappBack', 'WhatsApp is back')), 'log')
  assert.equal(reachOf('a line nobody named'), 'now')
})
