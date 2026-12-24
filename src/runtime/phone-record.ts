import { type Owner, sameAccount } from '../core/phone-knock.ts'
import type { Setup, World } from './phone-switch.ts'

type Kept = { setup: Setup; written: Setup; ended: boolean }
type Phones = { w: World; s: Kept }

const recorded = (s: Kept) => s.setup.mayBeUp ?? []
export const routeMayBeUp = (s: Kept) => recorded(s).length > 0
export const unwritten = (s: Kept) => s.setup !== s.written
export const mayBeUpFor = (s: Kept, owner: Owner) => recorded(s).some(kept => sameAccount(kept, owner))
export const hasUnreadableRecord = (s: Kept) => recorded(s).some(kept => !kept.login)
export const mayRemoveRouteOf = ({ w, s }: Phones, owner: Owner) => routeMayBeUp(s) && (w.door.held() || mayBeUpFor(s, owner))
export const routePort = ({ w, s }: Phones) => w.door.port() ?? s.setup.port

const others = (s: Kept, owner: Owner) => recorded(s).filter(kept => !sameAccount(kept, owner))
const exactly = (a: Owner, b: Owner) => a.id === b.id && a.login === b.login && a.name === b.name

export function writeSetup({ w, s }: Phones): boolean {
  try {
    w.setup.write(s.setup)
  } catch (e) {
    console.error('kage phone: could not save:', (e as Error).message)
    return false
  }
  s.written = s.setup
  return true
}

export function change(phones: Phones, to: Partial<Setup>): boolean {
  phones.s.setup = { ...phones.s.setup, ...to }
  return writeSetup(phones)
}

export function changeOnlyIfSaved(phones: Phones, to: Partial<Setup>): boolean {
  const { s } = phones, before = s.setup
  if (change(phones, to)) return true
  s.setup = before
  return false
}

export function ensureRouteOnDisk(phones: Phones, owner: Owner): boolean {
  const { s } = phones
  if (!unwritten(s) && recorded(s).some(kept => exactly(kept, owner))) return true
  return changeOnlyIfSaved(phones, { mayBeUp: [...others(s, owner), owner] })
}

export function markRouteUp(phones: Phones, owner: Owner) {
  change(phones, { mayBeUp: [...others(phones.s, owner), owner] })
}

export function markRouteGone(phones: Phones, owner: Owner) {
  if (mayBeUpFor(phones.s, owner)) change(phones, { mayBeUp: others(phones.s, owner) })
}

export async function holdPort({ w, s }: Phones): Promise<boolean> {
  if (w.door.held()) return true
  for (const port of await w.ports(s.setup.port, routeMayBeUp(s))) {
    if (s.ended) return false
    if (!await w.door.listen(port)) continue
    if (w.door.port() !== s.setup.port) s.setup = { ...s.setup, port: w.door.port() }
    return true
  }
  return false
}
