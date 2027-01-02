import { setTimeout as sleep } from 'node:timers/promises'
import type { Snapshot } from '../../core/browser-act.ts'

const LOOK_EVERY_MS = 250, STILL_MS = 500, MOST_MS = 6_000

export type Clock = { now: () => number; wait: (ms: number) => Promise<unknown>; timeUp: (ms: number) => Promise<unknown> }
type Watch = { look: () => Promise<Snapshot>; before?: Snapshot; leaving?: string; clock?: Clock }

const realClock: Clock = { now: Date.now, wait: ms => sleep(ms), timeUp: ms => sleep(ms, undefined, { ref: false }) }
const pictureOf = (page: Snapshot) => JSON.stringify([page.url, page.elements])

export async function loadedPage({ look, before, leaving, clock = realClock }: Watch): Promise<{ page: Snapshot; moving: boolean } | undefined> {
  const start = clock.now()
  const unread = () => undefined, timeUp = clock.timeUp(MOST_MS).then(unread)
  const old = before && pictureOf(before)
  let latest: Snapshot | undefined, last = '', since = start
  while (clock.now() < start + MOST_MS) {
    await clock.wait(LOOK_EVERY_MS)
    const page = await Promise.race([look().catch(unread), timeUp])
    if (!page) { last = ''; continue }
    latest = page
    const picture = pictureOf(page), now = clock.now()
    if (picture !== last) { last = picture; since = now; continue }
    if (now - since >= STILL_MS && picture !== old && page.url !== leaving && page.elements.length) return { page, moving: false }
  }
  return latest && { page: latest, moving: pictureOf(latest) !== old }
}
