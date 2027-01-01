export type Runner<M = unknown> = { start(key: string, id: string, first?: M): void; stop(key: string, asked?: boolean): void; lastActivity(key: string): number; busy(key: string): boolean | 'watching' | 'background'; outlivesHub?(key: string): boolean; unread?(key: string): M[] | undefined }

export function mixRunners<M>(panes: Runner<M>, next: Runner<M>, onPane: Set<string>): Runner<M> {
  const of = (k: string) => (onPane.has(k) ? panes : next)
  return {
    start: (k, id, first) => { onPane.delete(k); next.start(k, id, first) },
    stop: (k, asked) => { const w = of(k); onPane.delete(k); w.stop(k, asked) },
    lastActivity: k => of(k).lastActivity(k),
    busy: k => of(k).busy(k),
    unread: k => of(k).unread?.(k),
    outlivesHub: k => of(k).outlivesHub?.(k) ?? false,
  }
}
