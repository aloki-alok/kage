import type { Task } from './task.ts'

export type TypedHere = { all?: boolean; known: string[]; theirs: string[] }

export const typedHere = (m: Task) => !!m.onComputer && !m.replayed && !m.scheduled && !m.job

export const newTypedHere = (): TypedHere => ({ known: [], theirs: [] })

export function messageJoined(h: TypedHere, m: Task) { h.all = typedHere(m) && h.all !== false }

export function saidElsewhere(h: TypedHere) { h.all = false }

export function backgroundNow(h: TypedHere, ids: string[]) {
  const started = h.all ? [] : ids.filter(id => !h.known.includes(id))
  h.theirs = [...h.theirs.filter(id => ids.includes(id)), ...started]
  h.known = ids
}

export function processStarted(h: TypedHere) { h.known = h.theirs = [] }

export function turnEnded(h: TypedHere, left: Task[]) {
  if (h.all !== false || h.theirs.length || !left.every(typedHere)) return
  h.all = left.length > 0 || undefined
}
