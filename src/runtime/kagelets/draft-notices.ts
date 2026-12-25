const RETRY_MS = [60_000, 240_000, 900_000, 2_400_000]

export type Due = { id: string; text: string; tries?: number; at?: number }
export type Notify = (text: string, noted?: boolean) => Promise<boolean>

type Options = {
  notify: Notify
  log: (line: string) => void
  due: () => Due[]
  keep: (change: (due: Due[]) => Due[]) => void
}

export function draftNotices(o: Options) {
  const sending = new Set<string>()

  function after({ id, tries = 0 }: Due, sent: boolean, now: number) {
    const wait = RETRY_MS[tries]
    if (!sent && wait === undefined) o.log(`hand-over ${id}: its draft notice was given up after ${tries + 1} tries`)
    o.keep(due => due.flatMap(x => x.id !== id ? [x] : sent || wait === undefined ? [] : [{ ...x, tries: tries + 1, at: now + wait }]))
  }

  function send(due: Due, now: number) {
    if (sending.has(due.id) || now < (due.at ?? 0)) return
    sending.add(due.id)
    void (async () => o.notify(due.text, !due.tries))()
      .catch(() => false)
      .then(sent => after(due, sent, now))
      .catch(e => o.log(`hand-over ${due.id}: its draft notice was not recorded: ${(e as Error).message}`))
      .finally(() => sending.delete(due.id))
  }

  return (now: number) => o.due().forEach(due => send(due, now))
}
