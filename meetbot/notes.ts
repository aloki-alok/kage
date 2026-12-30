const AGAIN_MS = 5 * 60_000, TRIES = 14

export async function sendNotes(post: () => Promise<number>, wait: (ms: number) => Promise<unknown>) {
  for (let left = TRIES; ; left--) {
    const status = await post().catch((e: unknown) => String(e))
    if (typeof status === 'number' && status < 400) return
    if (left === 0 || (typeof status === 'number' && status !== 503)) throw new Error(`hub said ${status} to the transcript`)
    await wait(AGAIN_MS)
  }
}
