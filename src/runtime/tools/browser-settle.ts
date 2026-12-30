import { setTimeout as sleep } from 'node:timers/promises'
import type { Snapshot } from '../../core/browser-act.ts'

const LOOK_EVERY_MS = 250, NO_CHANGE_MS = 1_500, MOST_MS = 2_500, NO_LOAD_MS = 3_000, LOAD_MOST_MS = 6_000

export type Clock = { now: () => number; wait: (ms: number) => Promise<unknown>; timeUp: (ms: number) => Promise<unknown> }
type Watch = { look: () => Promise<Snapshot>; before?: Snapshot; loads: boolean; clock?: Clock }

const realClock: Clock = { now: Date.now, wait: ms => sleep(ms), timeUp: ms => sleep(ms, undefined, { ref: false }) }
const pictureOf = (page: Snapshot) => JSON.stringify([page.url, page.elements])

export async function settledPage({ look, before, loads, clock = realClock }: Watch): Promise<Snapshot | undefined> {
  const most = loads ? LOAD_MOST_MS : MOST_MS, start = clock.now()
  const quietEnd = start + (loads ? NO_LOAD_MS : NO_CHANGE_MS)
  const unread = () => undefined, timeUp = clock.timeUp(most).then(unread)
  const old = before && pictureOf(before)
  let latest: Snapshot | undefined, last = ''
  while (clock.now() < start + most) {
    await clock.wait(LOOK_EVERY_MS)
    const page = await Promise.race([look().catch(unread), timeUp])
    if (!page) { last = ''; continue }
    latest = page
    const picture = pictureOf(page), still = picture === last && (page.elements.length > 0 || !loads)
    if (still && (picture !== old || clock.now() >= quietEnd)) return page
    last = picture
  }
  return latest
}
