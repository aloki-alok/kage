import { readFileSync, writeFileSync } from 'node:fs'
import { dailyDue, expiredWaiting, grantsLine, heldLine, openWaiting, stopsAnswered } from '../core/ledgers.ts'
import { handledAsks } from '../core/handled.ts'
import { inboxItems, inboxNote } from '../core/inbox.ts'
import type { MorningEdit } from './morning-edit.ts'
import { ownerLines, ownerNotice } from '../core/messages.ts'
import { hourIn } from '../core/owner-profile.ts'
import { appPromises, appShownRow, calendarDay, reminderZone, duePromises, promiseNote, shownRow, type OwnerPromise } from '../core/promises.ts'
import { dueThoughts, shownRow as thoughtShownRow, thoughtNote, type Thought } from '../core/thoughts.ts'
import { mentionNote, unrepliedMentions } from '../core/mentions.ts'
import { proposalLine, proposals, receiptLine } from '../core/trust.ts'
import { retro, retroDue } from '../core/retro.ts'
import { loginWarning, type ClaudeLogin } from '../core/claude-login.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import type { Store } from '../runtime/store.ts'
import type { Calm } from './calm.ts'

const readFile = (f: string) => { try { return readFileSync(f, 'utf8') } catch { return '' } }

const WAITING_SHOWN = 5
type PrivateNotes = { zone: () => string; save: (text: string, at: number) => boolean }

function remindInApp(app: PrivateNotes, ledgers: Ledgers, now: number) {
  const zone = reminderZone(app.zone())
  if (hourIn(now, zone) < 9) return
  const today = calendarDay(now, zone)
  for (const p of appPromises(ledgers.text('promises'), today)) {
    const day = p.due === today ? 'today' : p.due
    if (app.save(`You planned to ${p.what} (${day}).`, now)) ledgers.add('promises', appShownRow(p))
  }
}

const block = (text: string | undefined) => text ? [text] : []
const list = (title: string, items: { link: string; what: string; when: string; then?: string }[]) => items.length ? [[`*${title} (${items.length})*`,
  ...items.map(i => `• ${i.link ? `<${i.link}|${i.what}>` : i.what} (since ${i.when.slice(0, 10)})${i.then ?? ''}`)].join('\n')] : []

function markShown(ledgers: Ledgers, promised: OwnerPromise[], thoughts: Thought[]) {
  for (const p of promised) ledgers.add('promises', shownRow(p))
  for (const t of thoughts) ledgers.add('thoughts', thoughtShownRow(t.id))
}

export function ownerDigests(o: { app?: PrivateNotes; dir: string; ledgers: Ledgers; store: Store; placeOf: (key: string) => string; costTracked: boolean; expireHours: () => number; pauseJob: (id: string) => boolean; notify:(text: string) => Promise<boolean>; claudeLogin?: () => Promise<ClaudeLogin | undefined>; calm?: Calm; edit?: MorningEdit }) {
  const calm = o.calm?.on() ? o.calm : undefined
  const DAILY = `${o.dir}/daily-sent`, RETRO = `${o.dir}/retro-sent`
  return {
    async dailyNote(now: number) {
      if (o.app) remindInApp(o.app, o.ledgers, now)
      const today = dailyDue(now, readFile(DAILY).trim() || undefined)
      if (!today) return
      const hours = o.expireHours(), tsv = o.ledgers.text('waiting')
      const expired = expiredWaiting(tsv, now, hours * 3600_000)
      const handled = handledAsks(tsv, now, 24 * 3600_000).map(h => ({ ...h, what: `${h.what} (${h.sure ? '' : 'probably: '}${h.why})` }))
      const jobIds = new Set(o.store.schedules().map(j => j.id)), said = stopsAnswered(tsv)
      const toPause = expired.filter(i => i.stopsJob && jobIds.has(i.stopsJob) && !((said.get(i.stopsJob) ?? '') >= i.when))
      const same = (a: { thread: string; what: string }) => (b: { thread: string; what: string }) => a.thread === b.thread && a.what === b.what
      const promised = duePromises(o.ledgers.text('promises'), today), promises = promiseNote(promised, o.placeOf), thoughts = dueThoughts(o.ledgers.text('thoughts'), today)
      const unreplied = unrepliedMentions(o.ledgers.text('mentions', new Date(now - 4 * 86_400_000).toISOString()), now), mentions = mentionNote(unreplied, o.placeOf)
      const at = Date.parse(`${today}T05:00:00Z`)
      const noCard = grantsLine(o.ledgers.text('grants'), at - 24 * 3600_000, at)
      const released = heldLine([...o.ledgers.events(new Date(at - 24 * 3600_000).toISOString().slice(0, 10)), ...o.ledgers.events(today)], at - 24 * 3600_000, at)
      const took = o.ledgers.text('trust-steps').split('\n').filter(Boolean).map(l => l.split('\t')).filter(([when = '']) => Date.parse(when) >= at - 24 * 3600_000 && Date.parse(when) < at).map(c => c.slice(1))
      const steps = receiptLine(took)
      const proposed = proposals(o.store.trustLines(), o.ledgers.text('trust-proposals'), now), propose = proposalLine(proposed)
      const login = await o.claudeLogin?.(), loginEnds = login && loginWarning(login, now)
      const happened = [...list('Handled with no answer from you. Reply in its thread if one still needs you', handled), ...list(`Dropped after ${hours} h. Reply in its thread if one still matters`, expired.filter(i => !toPause.includes(i)))]
      const did = [...block(noCard), ...block(released), ...block(steps)]
      const plain = o.calm?.note(calm ? [...happened, ...did].map((text, n) => ({ at: now, from: `daily ${n}`, text })) : [])
      const edit = calm && plain && await o.edit?.(plain.of, now), roundup = calm && plain && edit ? calm.edited(plain, edit) : plain
      const inbox = inboxItems(o.ledgers.text('waiting')).filter(i => !expired.some(same(i))), waiting = inboxNote(inbox, o.placeOf, calm && WAITING_SHOWN)
      const needsOwner = [...block(loginEnds), ...edit ? block(roundup?.text) : [], ...block(waiting), ...block(promises), ...block(thoughtNote(thoughts)), ...block(mentions)]
      const pausing = list('Kage pauses these now, because you did not say whether to stop them', toPause.map(i => ({ ...i, then: `. To bring it back: \`kage schedule resume ${i.stopsJob}\`` })))
      const parts = calm ? [...needsOwner, ...pausing, ...block(propose), ...edit ? [] : block(roundup?.text)] : [...needsOwner, ...happened, ...pausing, ...did, ...block(propose), ...(roundup?.of ?? []).map(k => k.text)]
      const sent = !parts.length || await o.notify(ownerNotice('dailyRoundup', parts.join('\n\n')))
      if (!sent) return
      if (roundup) o.calm!.sent(roundup)
      const held = [loginEnds && 'claude login', inbox.length && `${inbox.length} waiting`, promised.length && `${promised.length} promises`, thoughts.length && `${thoughts.length} thoughts`, unreplied.length && `${unreplied.length} mentions`, expired.length && `${expired.length} dropped`, handled.length && `${handled.length} handled`, noCard && 'grants', released && 'held releases', steps && `${took.length} steps`, propose && `${proposed.length} proposals`].filter(Boolean).join(', ')
      o.ledgers.event({ kind: 'daily-note', who: 'hub', trace: '', detail: `${today} ${parts.length ? `sent: ${held}` : 'nothing to say'}` })
      const saidNow = stopsAnswered(o.ledgers.text('waiting'))
      const stillOpen = expiredWaiting(o.ledgers.text('waiting'), now, hours * 3600_000)
      const settled = expired.filter(i => stillOpen.some(same(i)))
      for (const id of new Set(toPause.map(i => i.stopsJob!))) {
        const unanswered = toPause.filter(i => i.stopsJob === id).every(i => stillOpen.some(same(i)) && !((saidNow.get(id) ?? '') >= i.when))
        if (!unanswered || !o.pauseJob(id)) await o.notify(ownerLines.jobStillRuns(id))
        else settled.push(...openWaiting(o.ledgers.text('waiting')).filter(i => i.stopsJob === id && !settled.some(same(i))))
      }
      for (const i of settled) o.ledgers.add('waiting', ['expired', i.thread, '', i.what])
      for (const p of proposed) o.ledgers.add('trust-proposals', [p.who, p.kind, p.reach])
      markShown(o.ledgers, promised, thoughts)
      for (const m of unreplied) o.ledgers.add('mentions', ['shown', m.thread])
      o.store.save('inbox', inbox)
      writeFileSync(DAILY, today, { mode: 0o600 })
    },
    async weeklyRetro(now: number) {
      const last = Number(readFile(RETRO)) || undefined
      if (!retroDue(now, last)) return
      const lines = retro({ schedules: o.store.schedules(), placeOf: o.placeOf, runs: o.ledgers.text('runs'), posted: o.ledgers.text('posted'), costs: o.ledgers.text('costs'), costTracked: o.costTracked, now })
      const sent = !lines.length || await o.notify(ownerNotice('weeklyRetro', ['*Weekly retro*, from what Kage did this week.', ...lines].join('\n')))
      if (sent) writeFileSync(RETRO, String(now), { mode: 0o600 })
    },
  }
}
