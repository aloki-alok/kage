import { filesFolderName, ownFolders } from '../core/conversations.ts'
import type { Own } from './path-guards.ts'
import type { CanUseTool, HookCallback } from '@anthropic-ai/claude-agent-sdk'
import { runsWithoutCard } from '../core/tool-table.ts'
import { log } from './log.ts'
import { asksForOthers, lowestSender, teammateOf, type Sender } from '../core/gate.ts'
import { DREAM_KEY } from '../core/dream.ts'
import { dreamNoteRefusal, toolRefusal } from './path-guards.ts'
import { canAlwaysAllow, grantRefusal, postRefusal, shellGrant } from '../core/kagelets/kagelet.ts'
import { heldCommand } from '../core/held.ts'
import { heldStep } from '../core/step.ts'
import { markReached } from '../core/rerun.ts'
import { approvalPreview } from '../core/preview.ts'
import { channelReadText, eventNeedsCard } from '../core/tripwire.ts'
import { cardInThread } from '../core/thread-answer.ts'
import type { Review } from './kagelets/review.ts'
import { actingInput } from './deferred-approvals.ts'
import { SILENT_NOTE } from '../core/person-waits.ts'
import type { Task } from '../core/task.ts'
import type { Hub, Session, SdkOptions } from './sdk-sessions.ts'

export const senderNow = (o: Pick<SdkOptions, 'trustedNow'>, s: { sender?: Sender; turn: { task: Task }[] }): Sender | undefined =>
  s.sender !== 'trusted' ? s.sender : s.turn.some(x => x.task.trusted) && s.turn.every(x => !x.task.trusted || (o.trustedNow?.(x.task.trusted) ?? true)) ? 'trusted' : 'teammate'

export const denyAll = (s: Session) => { for (const done of [...s.asks.values()]) done('deny') }
const approvedProbe = new WeakMap<Session, string>()
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const channelProbe = (i: Record<string, unknown>) => {
  const c = i.on_channel, p = i.probe
  return record(c) && record(p) ? JSON.stringify([c.channel, c.match, c.bots, p.command, p.ignore, p.reads, p.writes]) : undefined
}
const saysWhat = (name: string, input: Record<string, unknown>, x: { title?: string; description?: string }) => {
  const c = input.on_channel, p = input.probe
  return name === 'mcp__kage__schedule' && record(c) && record(p) ? channelReadText(String(p.command), String(c.channel), c.match as string | undefined) : x.title ?? x.description ?? ''
}
const allowDeferred = (s: Session, name: string, input: Record<string, unknown>) => {
  const p = name === 'mcp__kage__schedule' ? channelProbe(input) : undefined
  if (p) approvedProbe.set(s, p)
  return Promise.resolve({ behavior: 'allow' as const, updatedInput: input })
}

const neverAsks = (s: Session) => { const low = lowestSender(s.turn.map(x => x.task)); return low === 'agent' || low === 'guest' ? low : undefined }

const outsideGrant = (o: SdkOptions, key: string, grant: string[], tool: string, input: Record<string, unknown>) =>
  (o.handedOnly(key) ? postRefusal(tool) : undefined) ?? grantRefusal(tool, grant, input, o.allowOf?.(key))

export function canUse({ o }: Hub, key: string, s: Session): CanUseTool {
  return (name, input, x) => {
    if (name === 'mcp__kage__schedule') approvedProbe.delete(s)
    return o.grantOf?.(key)
      ? Promise.resolve(outsideGrant(o, key, o.grantOf(key)!, name, input) ? { behavior: 'deny' as const, message: 'A kagelet approves nothing. Put what you needed and why in the needs of your report: your manager decides.' }
        : { behavior: 'allow' as const, updatedInput: input })
      : runsWithoutCard(name, input) && !eventNeedsCard(name, input, senderNow(o, s)) ? Promise.resolve({ behavior: 'allow' as const, updatedInput: input })
      : neverAsks(s) ? Promise.resolve({ behavior: 'deny' as const, message: 'This task may only answer: no card goes to the owner.' }) : o.deferred?.take(key, name, input, Date.now()) ? allowDeferred(s, name, input)
      : o.deferred && s.turn.length ? defer({ o }, key, s, name, saysWhat(name, input, x), input)
      : ask({ o }, key, s, name, saysWhat(name, input, x), input, x.signal)
  }
}

const soleTeammate = (turn: { task: Task }[]) => { const ids = new Set(turn.map(x => x.task.agent ? undefined : teammateOf(x.task.content)?.id)); return ids.size === 1 ? [...ids][0] : undefined }

export const ownOf = (key: string, s: Session): Own => ({ folders: [...ownFolders(key), ...s.folders ?? []], session: s.id, past: [...s.past ?? []] })

export function keepOwn(s: Session, { meta, past }: Task) {
  (s.folders ??= new Set()).add(filesFolderName(meta.channel, meta.thread_ts))
  if (past) (s.past ??= new Set()).add(past)
}

const saidNo = (at: number) => `Held back: the owner said no to this exact step on ${new Date(at).toLocaleDateString('en-CA')}. Do not run it or ask again. Tell the thread you stopped.`
const posting = new WeakMap<Session, Set<string>>()

async function othersStep({ o }: Hub, key: string, s: Session, command: Record<string, unknown> & { command: string }): Promise<{ released: true } | { reason: string } | undefined> {
  const kind = heldStep(command.command), now = Date.now(), same = JSON.stringify(command)
  if (!kind) return undefined
  if (o.deferred?.take(key, 'Bash', command, now)) return { released: true }
  if (senderNow(o, s) !== 'teammate') return undefined
  const asker = s.turn.map(x => x.task).find(t => asksForOthers(t.trusted && o.trustedNow?.(t.trusted) === false ? { ...t, trusted: undefined } : t))
  if (!asker && (s.turn.length || !s.others)) return undefined
  const deniedAt = o.deferred?.deniedAt(key, 'Bash', command, now)
  if (deniedAt) return { reason: saidNo(deniedAt) }
  const cards = posting.get(s) ?? new Set<string>(), wait = cards.has(same) ? 'same' : o.deferred?.waiting(key, 'Bash', command, now)
  const posts = !wait && o.deferred && s.turn.length > 0
  if (posts) posting.set(s, cards.add(same))
  const card = posts ? await defer({ o }, key, s, 'Bash', `A one-way step in a task that did not come from you: ${kind}.`, command, undefined, asker) : undefined
  if (posts) cards.delete(same)
  return { reason: card?.interrupt || wait === 'same' ? `Held: ${kind} is a one-way step. The owner's card is posted. Do not run it another way. Tell the thread it waits for the owner, and go on with the rest; when they answer, a new task says so.`
    : `Held: ${kind} is a one-way step, which only the owner approves, and no card could be posted now. Do not run it another way. Tell the thread it needs the owner.` }
}

export function preToolUse(h: Hub, key: string, s: Session): HookCallback {
  const { o } = h
  return async (input, toolUseID) => {
    const i = input as { tool_name: string; tool_input?: Record<string, unknown>; cwd?: string; agent_id?: string }
    const grant = o.grantOf?.(key)
    const path = toolRefusal(i.tool_name, i.tool_input ?? {}, neverAsks(s) ?? senderNow(o, s), { ...o, side: key.includes('#side-'), ...ownOf(key, s), ...i.cwd && { cwd: i.cwd } }) ?? (key === DREAM_KEY && o.ownMemory ? dreamNoteRefusal(i.tool_name, i.tool_input ?? {}, o.ownMemory) : undefined), held = grant && outsideGrant(o, key, grant, i.tool_name, i.tool_input ?? {})
    const step = !!held && !path && i.tool_name === 'Bash' && shellGrant(grant!), command = { ...actingInput('Bash', i.tool_input ?? {}), command: String(i.tool_input?.command ?? '') }
    const taken = step && !!o.deferred?.take(key, 'Bash', command, Date.now()), deniedAt = step && !taken ? o.deferred?.deniedAt(key, 'Bash', command, Date.now()) : undefined, wait = step && !taken && !deniedAt ? o.deferred?.waiting(key, 'Bash', command, Date.now()) : undefined
    const review = step && !taken && !deniedAt && wait !== 'same' ? await o.reviewHeld?.(key, command.command) : undefined, others = i.tool_name === 'Bash' && !grant && !path ? await othersStep(h, key, s, command) : undefined, released = taken || !!review?.release || !!others && 'released' in others, card = step && !released && !deniedAt && !wait && o.deferred && s.turn.length ? await defer({ o }, key, s, 'Bash', `A kagelet's one-way step: ${heldCommand(command.command)}.${canAlwaysAllow(command.command) ? ' Reply `always` to run it and let this exact command run with no ask from now on.' : ''}`, command, review?.said) : undefined
    const reason = released ? undefined : others && 'reason' in others ? others.reason : deniedAt ? saidNo(deniedAt) : card?.interrupt || wait === 'same' ? `Held: ${heldCommand(command.command)} is a one-way step. The owner's card is posted, so it is not in your needs. Go on with the rest of the job; when they answer, a new task says so.` : held || path
    if (grant) o.onTool?.(key, i.tool_name, reason || undefined)
    const marked = reason ? [] : markReached(s.turn, 'tools')
    if (marked.length) o.onReached?.(marked)
    if (!reason && toolUseID && i.tool_name === 'Bash' && senderNow(o, s) !== 'owner') o.steps?.started(key, toolUseID, command.command, soleTeammate(s.turn), i.tool_input?.run_in_background === true)
    return reason ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } } : released ? { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'allow' } }
      : !i.agent_id && !i.tool_name.startsWith('mcp__kage__') && o.silent?.(key) ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: SILENT_NOTE } } : {}
  }
}

export function ask({ o }: Pick<Hub, 'o'>, key: string, s: Session, tool: string, description: string, input: Record<string, unknown>, signal: AbortSignal) {
  const cp = channelProbe(input)
  if (tool === 'schedule' && cp && approvedProbe.get(s) === cp) { approvedProbe.delete(s); return Promise.resolve({ behavior: 'allow' as const, updatedInput: input }) }
  const id = requestId()
  return new Promise<{ behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string }>(resolve => {
    const done = (b: 'allow' | 'deny') => {
      s.asks.delete(id)
      if (b === 'allow' && tool === 'mcp__kage__schedule' && cp) approvedProbe.set(s, cp)
      o.live?.drop(id)
      resolve(b === 'allow' ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The owner did not approve this.' })
    }
    if (signal.aborted) return done('deny')
    s.asks.set(id, done)
    signal.addEventListener('abort', () => done('deny'), { once: true })
    s.kage.askOwner({ id, tool, description, preview: approvalPreview(tool, input), thread: cardInThread({ key, ownerThread: s.ownerThread, sender: senderNow(o, s) }) }).then(
      () => { if (s.asks.has(id)) { o.hub().permission(key, id); o.live?.add({ id, key, tool, input, at: Date.now() }) } },
      e => { log('permission prompt failed', e?.data?.error ?? e); done('deny') },
    )
  })
}

async function defer({ o }: Pick<Hub, 'o'>, key: string, s: Session, tool: string, description: string, input: Record<string, unknown>, review?: Review['said'], asker?: Task) {
  const store = o.deferred!
  const id = requestId()
  try { await s.kage.askOwner({ id, tool, description, preview: approvalPreview(tool, input), thread: cardInThread({ key, ownerThread: s.ownerThread, sender: senderNow(o, s) }) }) } catch (e) {
    log('permission prompt failed', (e as { data?: { error?: string } })?.data?.error ?? e)
    return { behavior: 'deny' as const, message: 'The owner did not approve this.' }
  }
  store.add({ id, key, tool, input, task: asker ?? s.turn.at(-1)!.task, ...review && { review } }, Date.now())
  return { behavior: 'deny' as const, interrupt: true, message: "The owner's card is posted. This turn ends here. When they answer, a new task says so." }
}

function requestId() {
  const abc = 'abcdefghijkmnopqrstuvwxyz'
  return Array.from({ length: 5 }, () => abc[Math.floor(Math.random() * abc.length)]).join('')
}
