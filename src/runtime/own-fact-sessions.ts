import type { Store } from './store.ts'

const NAME = 'ownFactSessions'

export function ownFactSessions(store: Pick<Store, 'load' | 'save'>, only: (key: string) => boolean) {
  const began = () => (store.load(NAME) ?? {}) as Record<string, string>
  const drop = (key: string) => {
    const { [key]: id, ...rest } = began()
    if (id) store.save(NAME, rest)
  }
  return {
    stale: (key: string, id: string | undefined) => !!id && only(key) && began()[key] !== id,
    opened(key: string, id: string, { ownFacts, resumed }: { ownFacts: boolean; resumed: boolean }) {
      if (!ownFacts) drop(key)
      else if (!resumed) store.save(NAME, { ...began(), [key]: id })
    },
    held: drop,
  }
}
