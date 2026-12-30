import { setTimeout as sleep } from 'node:timers/promises'
import type { Snapshot } from '../../core/browser-act.ts'

const LOOK_EVERY_MS = 250, STILL_MS = 500, NO_CHANGE_MS = 2_000, MOST_MS = 3_000, LOAD_MOST_MS = 6_000

export type Clock = { now: () => number; wait: (ms: number) => Promise<unknown>; timeUp: (ms: number) => Promise<unknown> }
type Watch = { look: () => Promise<Snapshot>; before?: Snapshot; loads: boolean; leaving?: string; clock?: Clock }

const realClock: Clock = { now: Date.now, wait: ms => sleep(ms), timeUp: ms => sleep(ms, undefined, { ref: false }) }
const pictureOf = (page: Snapshot) => JSON.stringify([page.url, page.elements])

export async function settledPage({ look, before, loads, leaving, clock = realClock }: Watch): Promise<{ page: Snapshot; moving: boolean } | undefined> {
  const most = loads ? LOAD_MOST_MS : MOST_MS, start = clock.now()
  const unread = () => undefined, timeUp = clock.timeUp(most).then(unread)
  const old = before && pictureOf(before)
  let latest: Snapshot | undefined, last = '', since = start
  while (clock.now() < start + most) {
    await clock.wait(LOOK_EVERY_MS)
    const page = await Promise.race([look().catch(unread), timeUp])
    if (!page) { last = ''; continue }
    latest = page
    const picture = pictureOf(page), now = clock.now()
    if (picture !== last) { last = picture; since = now; continue }
    const unchanged = picture === old || page.url === leaving || (loads && !page.elements.length)
    if (now - since >= STILL_MS && (!unchanged || (!loads && now - start >= NO_CHANGE_MS))) return { page, moving: false }
  }
  return latest && { page: latest, moving: pictureOf(latest) !== old }
}
