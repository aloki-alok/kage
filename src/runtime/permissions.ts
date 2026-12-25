import type { Permission } from '../core/app-contract.ts'
import { permissionRows, type Grants, type Revoke } from '../core/permissions.ts'
import { STANDING } from './kagelets/manager.ts'
import type { Store } from './store.ts'

const TIMES = 'grant-times'
type Times = Record<string, number>
const timesIn = (store: Pick<Store, 'load'>) => (store.load(TIMES) ?? {}) as Times

export function noteGrant(store: Pick<Store, 'load' | 'save'>, id: string, now: number) {
  store.save(TIMES, { ...timesIn(store), [id]: now })
}

export function forgetGrant(store: Pick<Store, 'load' | 'save'>, id: string) {
  const { [id]: gone, ...rest } = timesIn(store)
  if (gone !== undefined) store.save(TIMES, rest)
}

type Result = { ok: true } | { ok: false; why: string }
type Options = {
  store: Pick<Store, 'load' | 'save' | 'trustLines' | 'revokeTrust' | 'relayAllowed'>
  kagelets: {
    allowed: () => Grants['allowed']
    held: () => Grants['held']
    asks: () => Grants['asks']
    measured: () => Grants['measured']
    disallow: (name: string, command: string) => boolean
    unask: (name: string, list: 'people' | 'owners', id: string) => boolean
    unmeasure: (of: 'kagelet' | 'job', name: string) => void
    manager: { manage: (a: { action: 'revoke'; name: string }, now: number) => Promise<unknown> }
  }
  relay: (action: string, key?: string) => { ok: true } | { refused: string }
  placeOf: (key: string) => string
  config: () => Pick<Grants, 'shared' | 'teammateDb' | 'trusted' | 'apps' | 'github' | 'claude'>
}

const GONE = 'That permission is already gone.'
const done = (ok: boolean): Result => ok ? { ok: true } : { ok: false, why: GONE }

export function permissionHub(o: Options) {
  const standing = () => (o.store.load(STANDING) ?? {}) as Times
  const listed = () => permissionRows({
    lines: o.store.trustLines(), allowed: o.kagelets.allowed(), held: o.kagelets.held(), asks: o.kagelets.asks(), measured: o.kagelets.measured(),
    standing: standing(), relay: o.store.relayAllowed(), ...o.config(), times: timesIn(o.store), placeOf: o.placeOf,
  })
  async function revoke(r: Revoke): Promise<Result> {
    switch (r.kind) {
      case 'trust': return done(r.ids.filter(id => o.store.revokeTrust(id)).length > 0)
      case 'allow': return done(o.kagelets.disallow(r.name, r.command))
      case 'ask': return done(o.kagelets.unask(r.name, r.list, r.id))
      case 'measure': o.kagelets.unmeasure(r.of, r.name); return { ok: true }
      case 'tool': await o.kagelets.manager.manage({ action: 'revoke', name: r.tool }, Date.now()); return { ok: true }
      case 'relay': {
        const said = o.relay('deny', r.key)
        return 'refused' in said ? { ok: false, why: said.refused } : { ok: true }
      }
    }
  }
  return {
    list: (): Permission[] => listed().map(l => l.row),
    async remove(id: string): Promise<Result> {
      const found = listed().find(l => l.row.id === id)
      if (!found) return { ok: false, why: GONE }
      if (!found.revoke) return { ok: false, why: `${found.row.source}. Remove it there.` }
      const result = await revoke(found.revoke)
      if (result.ok && found.noted !== undefined) forgetGrant(o.store, found.noted)
      return result
    },
  }
}
