export const MAX_ATTACHMENTS = 20
export const SETTLE_MS = 280

type OnceOptions = { within?: number, now?: () => number }

export function once<A extends unknown[]>(act: (...args: A) => void | Promise<unknown>, { within = SETTLE_MS, now = () => performance.now() }: OnceOptions = {}): (...args: A) => void {
  let last = -Infinity
  let pending = false
  return (...args) => {
    const at = now()
    if (pending || at - last < within) return
    last = at
    const result = act(...args)
    if (!(result instanceof Promise)) return
    pending = true
    const free = () => { pending = false; last = now() }
    result.then(free, free)
  }
}

export function ignoreRepeat<E extends { repeat: boolean, preventDefault: () => void }>(handle: (event: E) => void): (event: E) => void {
  return event => {
    if (event.repeat) { event.preventDefault(); return }
    handle(event)
  }
}

export function capAttachments<T>(have: readonly T[], incoming: readonly T[]): { files: T[], dropped: number, notice: string | undefined } {
  const room = Math.max(0, MAX_ATTACHMENTS - have.length)
  const taken = incoming.slice(0, room)
  const dropped = incoming.length - taken.length
  const limit = `A message holds up to ${MAX_ATTACHMENTS} files.`
  const notice = dropped === 0 ? undefined : room > 0 ? `Attached the first ${room}. ${limit}` : limit
  return { files: [...have, ...taken], dropped, notice }
}

export function refuseOversized<T extends { name: string; size: number }>(files: readonly T[], most: number): { files: T[], notice: string | undefined } {
  const over = files.filter(f => f.size > most)
  const limit = `${Math.round(most / 1024 / 1024)} MB`
  const notice = !over.length ? undefined : over.length === 1 ? `${over[0]!.name} is over the ${limit} limit, so it was not attached.` : `${over.length} files are over the ${limit} limit, so they were not attached.`
  return { files: files.filter(f => f.size <= most), notice }
}
