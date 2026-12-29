import { DEFAULT_MODEL } from '../core/config.ts'
import { editInput, editOf, laterChecks, type Edit } from '../core/morning-note.ts'
import type { Kept } from '../core/roundup.ts'
import { claudeOnce, emptyRoom, GITHUB_READS } from '../runtime/claude-once.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import { log } from '../runtime/log.ts'
import type { Store } from '../runtime/store.ts'

const DAY = 86_400_000, MOST_DAYS = 7
const TIMEOUT_MS = 4 * 60_000

export type MorningEdit = (kept: Kept[], now: number) => Promise<Edit | undefined>
type Options = {
  dir: string
  ledgers: Pick<Ledgers, 'events'>
  store: Pick<Store, 'schedules'>
  zone: () => string
  hide: (s: string) => string
  ask?: (a: { system: string; prompt: string }) => Promise<string>
}

export function morningEdit(o: Options): MorningEdit {
  const ask = o.ask ?? (a => claudeOnce({ ...a, model: DEFAULT_MODEL, cwd: emptyRoom(o.dir), tools: 'Bash', allowed: GITHUB_READS, timeoutMs: TIMEOUT_MS }))
  function eventsSince(from: number, now: number) {
    const days = new Set<string>()
    for (let t = Math.max(from, now - MOST_DAYS * DAY); t < now + DAY; t += DAY) days.add(new Date(Math.min(t, now)).toISOString().slice(0, 10))
    return [...days].flatMap(d => o.ledgers.events(d))
  }
  return async (kept, now) => {
    if (!kept.length) return undefined
    try {
      const events = eventsSince(Math.min(now, ...kept.map(k => k.at)), now)
      const watch = new Map(o.store.schedules().map(j => [`job ${j.id}`, o.hide(j.prompt)]))
      const items = kept.map(k => ({ kept: { ...k, text: o.hide(k.text) }, watch: watch.get(k.from), later: laterChecks(events, k.from, k.at) }))
      const edit = editOf(await ask(editInput(items, o.zone())), items.map(i => i.kept))
      if ('lines' in edit) return edit
      log('morning note not rewritten', edit.refused)
    } catch (e) { log('morning note not rewritten', (e as Error).message) }
    return undefined
  }
}
