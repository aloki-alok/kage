export const OPEN_PAGES = ['connectors', 'you', 'kage', 'alerts', 'voice'] as const
export const APP_LOOKS = ['cards', 'chats', 'jobs', 'connectors', 'settings'] as const
export type AppLook = (typeof APP_LOOKS)[number]
const THEMES = ['system', 'light', 'dark'] as const
const ORDERS_KEPT = 300
const FRESH_MS = 30_000

type OrderDo =
  | { do: 'open'; key?: string; page?: (typeof OPEN_PAGES)[number] }
  | { do: 'theme'; value: (typeof THEMES)[number] }
  | { do: 'sounds' | 'previews' | 'sidebar'; value: boolean }
  | { do: 'speed'; value: number }
  | { do: 'unread'; key: string }
export type AppOrder = OrderDo & { id: number; at: number }

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.some(x => x === v)

export function readOrder(m: Record<string, unknown>): OrderDo | string {
  const { key, page, value } = m
  switch (m.do) {
    case 'open':
      if (typeof key === 'string' && key) return { do: 'open', key }
      return oneOf(OPEN_PAGES, page) ? { do: 'open', page } : `open takes a chat key, or a page: ${OPEN_PAGES.join(', ')}`
    case 'theme': return oneOf(THEMES, value) ? { do: 'theme', value } : `theme is one of ${THEMES.join(', ')}`
    case 'sounds': case 'previews': case 'sidebar': return typeof value === 'boolean' ? { do: m.do, value } : `${m.do} takes value true or false`
    case 'speed': return typeof value === 'number' && value >= 0.8 && value <= 1.5 ? { do: 'speed', value } : 'speed is a number from 0.8 to 1.5'
    case 'unread': return typeof key === 'string' && key ? { do: 'unread', key } : 'unread takes the chat key'
    default: return 'that is not something the app window does'
  }
}

const slotOf = (o: OrderDo) => `${o.do}:${'key' in o && o.do !== 'open' ? o.key : ''}`

export function withOrder(list: readonly AppOrder[], order: OrderDo, at: number): AppOrder[] {
  const slot = slotOf(order), before = list.find(o => slotOf(o) === slot)
  const id = Math.max(at, (list.at(-1)?.id ?? 0) + 1)
  return [...list.filter(o => o !== before), { ...order, id, at }].slice(-ORDERS_KEPT)
}

export const newOrders = (list: readonly AppOrder[], after: number, now: number): AppOrder[] =>
  list.filter(o => o.id > after && (o.do !== 'open' || now - o.at < FRESH_MS))
