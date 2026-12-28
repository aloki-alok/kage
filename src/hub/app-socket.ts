import type { stopLine } from '../core/board.ts'
import type { Dispatcher } from '../core/sessions.ts'
import type { ToSession } from '../runtime/protocol.ts'
import type { Store } from '../runtime/store.ts'
import { eraseThread, threadMeta as threadMetaStore } from '../runtime/thread-meta.ts'
import { kageletShelves, type Shelves } from './app-reads.ts'

type ThreadParts = Shelves & {
  PROJECT: string
  store: Store
  d: Dispatcher<ToSession>
  stopThread: (key: string, cut: boolean) => ReturnType<typeof stopLine>
  ownerChat: () => string | undefined
}

export function hubThreadMeta(parts: ThreadParts) {
  const { DIR, PROJECT, store, ledgers, d, stopThread, ownerChat } = parts
  const inThread = (key: string, k: string) => k === key || k.startsWith(`${key}#`)
  const liveKeys = () => {
    const s = d.status(Date.now())
    return [...s.live.map(l => l.key), ...s.waiting, ...s.held]
  }
  return threadMetaStore({
    store,
    ledgers,
    known: key => !!d.idOf(key),
    end: key => void stopThread(key, false),
    ownerChat,
    live: key => liveKeys().some(k => inThread(key, k)),
    kageletsAt: key =>
      Object.values(kageletShelves(parts, Date.now()))
        .flat()
        .filter(r => r.key?.startsWith(`${key}#side-kagelet-`))
        .map(r => r.name),
    erase: key => {
      for (const k of Object.keys(d.saved()).filter(k => inThread(key, k))) d.reset(k)
      eraseThread({ store, project: PROJECT, files: `${DIR}/files` }, key)
    },
  })
}
