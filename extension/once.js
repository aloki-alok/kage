const REPEATABLE = new Set(['tabs', 'read', 'screenshot', 'quiet', 'snapshot', 'describe', 'crop', 'version'])
const MOST_KEPT = 50

export const MAY_HAVE_HAPPENED = 'this step may have happened already: look at the page before you repeat it'

export async function firstTime(store, { id, op }) {
  if (REPEATABLE.has(op)) return true
  const { begun } = await store.get({ begun: [] })
  if (begun.includes(id)) return false
  await store.set({ begun: [...begun, id].slice(-MOST_KEPT) })
  return true
}
export const unfinished = ({ op }, seconds) => `it did not finish in ${seconds} s${REPEATABLE.has(op) ? '' : `, and ${MAY_HAVE_HAPPENED}`}`
