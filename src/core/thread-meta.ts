import { MAIN_CHAT } from './conversations.ts'

const isOwnerHome = (key: string, ownerChat?: string) => {
  const home = key.replace(/#.*$/, '').replace(/^[a-z][a-z0-9-]{1,20}\//, '')
  return home === MAIN_CHAT || (ownerChat !== undefined && home === `wa:${ownerChat}`)
}
export const threadOf = (key: string) => key.replace(/#.*$/, '')

export type ThreadMeta = { title?: string; pinned?: true; muted?: true; archived?: number }
export type ThreadMetaTable = Record<string, ThreadMeta>
const THREAD_VERBS = ['rename', 'pin', 'unpin', 'mute', 'unmute', 'archive', 'restore', 'delete'] as const
type ThreadVerb = (typeof THREAD_VERBS)[number]
export const isThreadVerb = (v: unknown): v is ThreadVerb => (THREAD_VERBS as readonly unknown[]).includes(v)

const TITLE_MAX = 80
type Change = { table: ThreadMetaTable; text: string; forget?: true } | { refused: string }

function put(table: ThreadMetaTable, key: string, meta: ThreadMeta): ThreadMetaTable {
  const { [key]: _, ...rest } = table
  const kept = Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== undefined)) as ThreadMeta
  return Object.keys(kept).length ? { ...rest, [key]: kept } : rest
}

export function changeThreadMeta(table: ThreadMetaTable, key: string, verb: ThreadVerb, o: { title?: string; now: number; ownerChat?: string }): Change {
  const meta = table[key] ?? {}
  const set = (next: ThreadMeta, text: string): Change => ({ table: put(table, key, { ...meta, ...next }), text })
  switch (verb) {
    case 'rename': {
      const clean = o.title?.replace(/\s+/g, ' ').trim()
      if (!clean) return { refused: 'give the new title' }
      if (clean.length > TITLE_MAX) return { refused: `a title is at most ${TITLE_MAX} characters` }
      return set({ title: clean }, `renamed to "${clean}"`)
    }
    case 'pin': return set({ pinned: true }, 'pinned')
    case 'unpin': return set({ pinned: undefined }, 'unpinned')
    case 'mute': return set({ muted: true }, 'muted')
    case 'unmute': return set({ muted: undefined }, 'unmuted')
    case 'archive':
      if (isOwnerHome(key, o.ownerChat)) return { refused: 'the main chat cannot be archived' }
      return set({ archived: meta.archived ?? o.now }, 'archived')
    case 'restore': return set({ archived: undefined }, 'restored')
    case 'delete':
      if (isOwnerHome(key, o.ownerChat)) return { refused: 'the main chat cannot be deleted' }
      if (meta.archived === undefined) return { refused: 'archive it first: only an archived thread is deleted for good' }
      return { table: put(table, key, {}), text: 'deleted for good', forget: true }
  }
}
