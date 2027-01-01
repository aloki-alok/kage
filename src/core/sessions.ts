import { ownerNotice } from './messages.ts'
import type { Live } from './board.ts'
export type Delivery = 'sent' | 'starting' | 'queued' | 'held' | 'failed'
export const startFailedNote = (place: string, why: string | undefined, scheduled = false) => ownerNotice('startFailed',
  `Kage could not start a session for ${scheduled ? `a scheduled run in ${place}, so that run did not happen` : `${place}, so that message has no answer yet`}.${why ? ` Cause: ${why.replace(/\s+/g, ' ').slice(0, 200)}.` : ''}
Run kage doctor and do the fix it names, then ${scheduled ? 'the next scheduled run tries again' : 'tag Kage there again'}.`)
type Unquiet = 'busy' | 'asking' | 'starting' | 'watching' | 'just active' | 'waiting for a slot' | 'open in a terminal'

export type Runner<M = unknown> = { start(key: string, id: string, first?: M): void; stop(key: string, asked?: boolean): void; lastActivity(key: string): number; busy(key: string): boolean | 'watching' | 'background'; outlivesHub?(key: string): boolean }

export function mixRunners<M>(panes: Runner<M>, next: Runner<M>, onPane: Set<string>): Runner<M> {
  const of = (k: string) => (onPane.has(k) ? panes : next)
  return {
    start: (k, id, first) => { onPane.delete(k); next.start(k, id, first) },
    stop: (k, asked) => { const w = of(k); onPane.delete(k); w.stop(k, asked) },
    lastActivity: k => of(k).lastActivity(k),
    busy: k => of(k).busy(k),
    outlivesHub: k => of(k).outlivesHub?.(k) ?? false,
  }
}

type Options<M> = {
  max: number; idleMs: number; connectMs: number; evictMs: number; newId: () => string; saved?: Record<string, string>
  onSent?: (key: string, m: M) => void; onAccepted?: (key: string, m: M) => void
  stale: (key: string, id: string) => boolean; onHeld: (key: string) => void
}

export class Dispatcher<M> {
  #runner: Runner<M>
  #opts: Options<M>
  #ids: Map<string, string>
  #live = new Set<string>()
  #conns = new Map<string, (m: M) => void>()
  #pending = new Map<string, M[]>()
  #touched = new Map<string, number>()
  #waiting: string[] = []
  #held = new Set<string>()
  #midTurn = new Map<string, M[]>()
  #ending = new Set<string>()
  #perms = new Map<string, string>()
  #startedAt = new Map<string, number>()

  constructor(w: Runner<M>, o: Options<M>) {
    this.#runner = w
    this.#opts = o
    this.#ids = new Map(Object.entries(o.saved ?? {}))
  }

  saved = () => Object.fromEntries(this.#ids)
  idOf = (key: string) => this.#ids.get(key)
  resumable = (key: string) => { const id = this.#ids.get(key); return id && this.#opts.stale(key, id) ? undefined : id }
  connection = (key: string) => this.#conns.get(key)
  lanesOf = (key: string) => [...new Set([...this.#ids.keys(), ...this.#live, ...this.#waiting])].filter(k => k.startsWith(`${key}#`))

  adopt(keys: string[], now: number) {
    for (const k of keys) if (this.#ids.has(k)) { this.#live.add(k); this.#startedAt.set(k, now) }
  }

  lastStartError(): string | undefined { return this.#startError }
  task(key: string, msg: M, now: number): Delivery {
    const delivery = this.#deliver(key, msg, now)
    if (delivery !== 'failed') this.#opts.onAccepted?.(key, msg)
    return delivery
  }

  #deliver(key: string, msg: M, now: number): Delivery {
    this.#touched.set(key, now)
    this.#ending.delete(key)
    if (this.#live.has(key) && !this.resumable(key)) this.#close(key)
    const send = this.#conns.get(key)
    if (send) {
      this.#hand(key, msg, send)
      return 'sent'
    }
    if (!this.#pending.has(key)) this.#startedAt.set(key, now)
    this.#pending.set(key, [...(this.#pending.get(key) ?? []), msg])
    if (this.#held.has(key)) return 'held'
    if (this.#live.has(key)) return 'starting'
    return this.#admit(key, now)
  }

  #hand(key: string, msg: M, send: (m: M) => void) {
    this.#midTurn.set(key, this.#running(key) ? [...(this.#midTurn.get(key) ?? []), msg] : [])
    send(msg)
    this.#opts.onSent?.(key, msg)
  }

  read(messages: readonly M[]) {
    for (const [key, unread] of this.#midTurn) this.#midTurn.set(key, unread.filter(m => !messages.includes(m)))
  }

  quietEverywhere = (now: number): boolean => this.unquiet(now).length === 0

  unquiet(now: number): { key: string; why: Unquiet }[] {
    const s = this.status(now)
    const out: { key: string; why: Unquiet }[] = []
    for (const l of s.live) {
      const settled = l.state === 'quiet' || (l.state === 'watching' && this.#runner.outlivesHub?.(l.key))
      if (!settled) out.push({ key: l.key, why: l.state as Unquiet })
      else if (l.quietMs < this.#opts.evictMs) out.push({ key: l.key, why: 'just active' })
    }
    for (const key of s.waiting) out.push({ key, why: 'waiting for a slot' })
    for (const key of s.held) out.push({ key, why: 'open in a terminal' })
    return out
  }

  hasFreeSlot = (key: string) => this.#live.has(key) || (this.#live.size < this.#opts.max && !this.#waiting.length)

  startsNow = (key: string, now: number) => this.#live.has(key)
    || (!this.#waiting.length && (this.#live.size < this.#opts.max || !!this.#quietest(now)))

  end(key: string, asked?: boolean): M[] {
    if (this.#live.has(key)) this.#close(key, asked)
    const unread = this.#pending.get(key) ?? []
    this.#pending.delete(key)
    this.#waiting = this.#waiting.filter(k => k !== key)
    return unread
  }

  reset(key: string) {
    this.end(key)
    this.#ids.delete(key)
  }

  #admit(key: string, now: number): 'starting' | 'queued' | 'failed' {
    const quiet = this.#live.size < this.#opts.max ? undefined : this.#quietest(now)
    if (quiet) this.#close(quiet)
    if (this.#live.size < this.#opts.max) {
      if (this.#start(key, now)) return 'starting'
      this.#pending.delete(key)
      return 'failed'
    }
    if (!this.#waiting.includes(key)) this.#waiting.push(key)
    return 'queued'
  }

  hold(key: string): { id: string; cut?: 'busy' | 'asking' | 'watching' } | { refused: 'unknown' | 'held' } {
    const id = this.#ids.get(key)
    if (!id) return { refused: 'unknown' }
    if (this.#held.has(key)) return { refused: 'held' }
    let cut: 'busy' | 'asking' | 'watching' | undefined
    if (this.#live.has(key)) {
      const kind = this.#busyKind(key)
      cut = [...this.#perms.values()].includes(key) ? 'asking' : kind === true ? 'busy' : kind ? 'watching' : undefined
      const queued = cut ? this.#midTurn.get(key) ?? [] : []
      if (queued.length) this.#pending.set(key, [...queued, ...this.#pending.get(key) ?? []])
      this.#close(key, true)
    }
    this.#waiting = this.#waiting.filter(k => k !== key)
    this.#held.add(key)
    this.#opts.onHeld(key)
    return cut ? { id, cut } : { id }
  }

  stop(key: string, now: number): { ok: true } | { refused: 'closed' | 'starting' | 'busy' | 'asking' } {
    if (!this.#live.has(key)) return { refused: 'closed' }
    if (!this.#conns.has(key)) return { refused: 'starting' }
    if ([...this.#perms.values()].includes(key)) return { refused: 'asking' }
    if (now - this.#last(key) < this.#opts.evictMs || this.#busy(key)) return { refused: 'busy' }
    this.#close(key, true)
    return { ok: true }
  }

  endThread(key: string, cut: boolean):
    { ok: true; ending?: true; asking?: true; cut?: 'busy' | 'asking'; dropped: M[] } | { refused: 'closed' } {
    const live = this.#live.has(key)
    if (!live && !this.#waiting.includes(key)) return { refused: 'closed' }
    const running = !live ? undefined : !this.#conns.has(key) || this.#busyKind(key) === true ? 'busy'
      : [...this.#perms.values()].includes(key) ? 'asking' : undefined
    if (running && !cut) { this.#ending.add(key); return { ok: true, ending: true, ...(running === 'asking' && { asking: true as const }), dropped: [] } }
    this.#ending.delete(key)
    const queued = running ? this.#midTurn.get(key) ?? [] : []
    return { ok: true, ...(running && { cut: running }), dropped: [...queued, ...this.end(key, true)] }
  }

  release(key: string, now: number): M[] {
    const waiting = this.#pending.get(key)
    if (!this.#held.delete(key) || !waiting) return []
    return this.#admit(key, now) === 'failed' ? waiting : []
  }

  status(now: number) {
    const asking = new Set(this.#perms.values())
    const state = (k: string): Live['live'][number]['state'] => {
      if (!this.#conns.has(k)) return 'starting'
      const b = this.#busyKind(k)
      return b === true ? 'busy' : asking.has(k) ? 'asking' : b ? 'watching' : 'quiet'
    }
    return {
      live: [...this.#live].map(key => ({ key, state: state(key), quietMs: now - this.#last(key) })),
      waiting: [...this.#waiting],
      held: [...this.#held],
      max: this.#opts.max,
    }
  }

  #last = (k: string) => Math.max(this.#touched.get(k) ?? 0, this.#runner.lastActivity(k))

  hasBackground = (k: string) => this.#live.has(k) && this.#busyKind(k) === 'background'
  #busy(k: string): boolean { return !!this.#busyKind(k) }
  #running(k: string): boolean { const b = this.#busyKind(k); return b === true || b === 'watching' }
  #busyKind(k: string): boolean | 'watching' | 'background' {
    try { return this.#runner.busy(k) } catch { return true }
  }

  #quietest(now: number): string | undefined {
    const asking = new Set(this.#perms.values())
    let best: string | undefined
    for (const k of this.#live) {
      if (!this.#conns.has(k) || this.#pending.has(k) || asking.has(k)) continue
      if (now - this.#last(k) < this.#opts.evictMs || this.#busy(k)) continue
      if (!best || this.#last(k) < this.#last(best)) best = k
    }
    return best
  }

  #close(k: string, asked?: boolean) {
    this.#midTurn.delete(k)
    this.#runner.stop(k, asked)
    this.#live.delete(k)
    this.#conns.delete(k)
    for (const [id, key] of this.#perms) if (key === k) this.#perms.delete(id)
  }

  connect(key: string, send: (m: M) => void): boolean {
    if (!this.#live.has(key)) return false
    this.#conns.set(key, send)
    for (const m of this.#pending.get(key) ?? []) this.#hand(key, m, send)
    this.#pending.delete(key)
    return true
  }

  disconnect(key: string, send: (m: M) => void) {
    if (this.#conns.get(key) !== send) return
    this.#conns.delete(key)
    for (const [id, k] of this.#perms) if (k === key) this.#perms.delete(id)
  }

  permission(key: string, requestId: string) { this.#perms.set(requestId, key) }

  verdict(requestId: string, msg: M): boolean {
    const send = this.#conns.get(this.#perms.get(requestId) ?? '')
    if (!send) return false
    this.#perms.delete(requestId)
    send(msg)
    return true
  }

  sweep(now: number): M[] {
    const dropped: M[] = []
    const asking = new Set(this.#perms.values())
    for (const k of this.#ending) {
      if (!this.#live.has(k)) this.#ending.delete(k)
      else if (this.#conns.has(k) && !asking.has(k) && this.#busyKind(k) !== true) { this.#ending.delete(k); this.end(k, true) }
    }
    for (const k of this.#live) {
      const pending = this.#pending.get(k)
      if (pending && !this.#conns.has(k)) {
        if (now - (this.#startedAt.get(k) ?? now) < this.#opts.connectMs) continue
        dropped.push(...pending)
        this.#pending.delete(k)
      } else if (pending || now - this.#last(k) < this.#opts.idleMs || asking.has(k) || this.#busy(k)) continue
      this.#close(k)
    }
    while (this.#waiting.length) {
      if (this.#live.size >= this.#opts.max) {
        const quiet = this.#quietest(now)
        if (!quiet) break
        this.#close(quiet)
      }
      const k = this.#waiting.shift()!
      if (!this.#start(k, now)) {
        dropped.push(...this.#pending.get(k) ?? [])
        this.#pending.delete(k)
      }
    }
    return dropped
  }

  ready(key: string): 'ready' | 'busy' | 'blocked' {
    if (this.#held.has(key) || this.#pending.has(key) || this.#waiting.includes(key)) return 'blocked'
    if (!this.#live.has(key)) return 'ready'
    if (!this.#conns.has(key)) return 'blocked'
    return this.#running(key) ? 'busy' : 'ready'
  }

  #startError: string | undefined
  #start(key: string, now: number): boolean {
    if (!this.resumable(key)) this.#ids.set(key, this.#opts.newId())
    try {
      this.#runner.start(key, this.#ids.get(key)!, this.#pending.get(key)?.[0])
    } catch (e) {
      this.#startError = String((e as Error)?.message ?? e)
      return false
    }
    this.#startError = undefined
    this.#waiting = this.#waiting.filter(k => k !== key)
    this.#live.add(key)
    this.#startedAt.set(key, now)
    return true
  }
}
