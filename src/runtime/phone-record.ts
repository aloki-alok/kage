import { type Owner, sameAccount } from '../core/phone-knock.ts'
import type { Setup, World } from './phone-switch.ts'

type Kept = { kept: Setup; wanted: boolean; unsaved?: string; ended: boolean }
type Phones = { w: World; s: Kept }

const recorded = (s: Kept) => s.kept.made ?? []
export const routeMayBeUp = (s: Kept) => recorded(s).length > 0
export const hasRecordFor = (s: Kept, owner: Owner) => recorded(s).some(made => sameAccount(made, owner))
export const hasUnreadableRecord = (s: Kept) => recorded(s).some(made => !made.login)
export const mayRemoveRouteOf = ({ w, s }: Phones, owner: Owner) => routeMayBeUp(s) && (w.door.held() || hasRecordFor(s, owner))
export const routePort = ({ w, s }: Phones) => w.door.port() ?? s.kept.port

const recordedWith = (s: Kept, owner: Owner) => [...recorded(s).filter(made => !sameAccount(made, owner)), owner]

export function saveSetup({ w, s }: Phones, change: Partial<Setup>): boolean {
  const next = { ...s.kept, wanted: s.wanted, ...change }
  try {
    w.setup.write(next)
  } catch (e) {
    console.error('kage phone: could not save:', (e as Error).message)
    return false
  }
  s.kept = next
  s.unsaved = undefined
  return true
}

export function savedBeforeServing(phones: Phones, owner: Owner): boolean {
  const { s } = phones
  if (recorded(s).some(made => made.login === owner.login && made.name === owner.name)) return true
  return saveSetup(phones, { made: recordedWith(s, owner) })
}

export function recordServedRoute(phones: Phones, owner: Owner) {
  const { s } = phones
  s.kept = { ...s.kept, made: recordedWith(s, owner) }
  saveSetup(phones, {})
}

export function forgetRemovedRoute(phones: Phones, owner: Owner) {
  const { s } = phones
  if (!hasRecordFor(s, owner)) return
  s.kept = { ...s.kept, made: recorded(s).filter(made => !sameAccount(made, owner)) }
  saveSetup(phones, {})
}

export async function holdPort(phones: Phones): Promise<boolean> {
  const { w, s } = phones
  if (w.door.held()) return true
  for (const port of await w.ports(s.kept.port, routeMayBeUp(s))) {
    if (s.ended) return false
    if (!await w.door.listen(port)) continue
    const bound = w.door.port()
    if (bound !== s.kept.port) {
      s.kept = { ...s.kept, port: bound }
      saveSetup(phones, {})
    }
    return true
  }
  return false
}
