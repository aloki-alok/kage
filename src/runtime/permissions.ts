import type { Permission } from '../core/app-contract.ts'
import { permissionRows } from '../core/permissions.ts'
import { STANDING } from './kagelets/manager.ts'
import type { Store } from './store.ts'

const TIMES = 'grant-times'
type Times = Record<string, number>
const timesIn = (store: Pick<Store, 'load'>) => (store.load(TIMES) ?? {}) as Times

export function noteGrant(store: Pick<Store, 'load' | 'save'>, id: string, now: number) {
  const times = timesIn(store)
  if (times[id] === undefined) store.save(TIMES, { ...times, [id]: now })
}

export function forgetGrant(store: Pick<Store, 'load' | 'save'>, id: string) {
  const { [id]: gone, ...rest } = timesIn(store)
  if (gone !== undefined) store.save(TIMES, rest)
}

type Result = { ok: true } | { ok: false; why: string }
type Options = {
  store: Pick<Store, 'load' | 'save' | 'trustLines' | 'revokeTrust' | 'relayAllowed'>
  kagelets: {
    allowed: () => { name: string; command: string }[]
    disallow: (name: string, command: string) => boolean
    manager: { manage: (a: { action: 'revoke'; name: string }, now: number) => Promise<unknown> }
  }
  relay: (action: string, key?: string) => { ok: true } | { refused: string }
  placeOf: (key: string) => string
  config: () => { shared: readonly string[]; teammateDb: readonly string[]; claude: readonly string[] }
}

const GONE = 'That permission is already gone.'

export function permissionHub(o: Options) {
  const standing = () => (o.store.load(STANDING) ?? {}) as Times
  const list = (): Permission[] => permissionRows({
    lines: o.store.trustLines(), allowed: o.kagelets.allowed(), standing: standing(), relay: o.store.relayAllowed(), ...o.config(), times: timesIn(o.store), placeOf: o.placeOf,
  })
  const removers: Record<string, (rest: string) => Promise<Result>> = {
    trust: async id => o.store.revokeTrust(id) ? { ok: true } : { ok: false, why: GONE },
    kagelet: async rest => {
      const at = rest.indexOf(':'), name = rest.slice(0, at), command = rest.slice(at + 1)
      return o.kagelets.disallow(name, command) ? { ok: true } : { ok: false, why: GONE }
    },
    tool: async tool => {
      await o.kagelets.manager.manage({ action: 'revoke', name: tool }, Date.now())
      return { ok: true }
    },
    relay: async key => {
      const said = o.relay('deny', key)
      return 'refused' in said ? { ok: false, why: said.refused } : { ok: true }
    },
  }
  return {
    list,
    async remove(id: string): Promise<Result> {
      const row = list().find(p => p.id === id)
      if (!row) return { ok: false, why: GONE }
      if (row.config) return { ok: false, why: `${row.source}. Remove it there.` }
      const at = id.indexOf(':'), done = await removers[id.slice(0, at)]!(id.slice(at + 1))
      if (done.ok) forgetGrant(o.store, id)
      return done
    },
  }
}
