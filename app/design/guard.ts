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

export function unlessBusy<E extends { preventDefault: () => void }>(busy: boolean, handle: ((event: E) => void) | undefined): ((event: E) => void) | undefined {
  return busy ? event => event.preventDefault() : handle
}

export function capAttachments<T>(have: readonly T[], incoming: readonly T[]): { files: T[], dropped: number, notice: string | undefined } {
  const room = Math.max(0, MAX_ATTACHMENTS - have.length)
  const taken = incoming.slice(0, room)
  const dropped = incoming.length - taken.length
  const limit = `A message holds up to ${MAX_ATTACHMENTS} files.`
  const notice = dropped === 0 ? undefined : room > 0 ? `Attached the first ${room}. ${limit}` : limit
  return { files: [...have, ...taken], dropped, notice }
}

function refusal(files: readonly { name: string }[], fault: string): string | undefined {
  if (!files.length) return undefined
  return files.length === 1 ? `${files[0]!.name} is ${fault}, so it was not attached.` : `${files.length} files are ${fault}, so they were not attached.`
}

export function refuseUnsendable<T extends { name: string; size: number }>(files: readonly T[], most: number): { files: T[], notice: string | undefined } {
  const over = refusal(files.filter(f => f.size > most), `over the ${Math.round(most / 1024 / 1024)} MB limit`)
  const empty = refusal(files.filter(f => f.size === 0), 'empty')
  return { files: files.filter(f => f.size > 0 && f.size <= most), notice: [over, empty].filter(Boolean).join(' ') || undefined }
}
