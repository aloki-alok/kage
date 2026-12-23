export const LOOK_COLORS = ['ember', 'honey', 'green', 'teal', 'blue', 'indigo', 'violet', 'pink'] as const
export const LOOK_ICONS = ['words', 'dm', 'channel', 'mail', 'call', 'sched', 'watch', 'bolt', 'code', 'bug', 'data', 'tool', 'rocket', 'chart', 'money', 'cart', 'work', 'people', 'book', 'idea', 'lab', 'shield', 'globe', 'home', 'plane', 'cup', 'music', 'camera', 'game', 'flag', 'star', 'heart'] as const
export const OPEN_PAGES = ['connectors', 'you', 'kage', 'work', 'alerts', 'voice', 'look'] as const
export const APP_LOOKS = ['cards', 'chats', 'jobs', 'connectors', 'settings'] as const
export type AppLook = (typeof APP_LOOKS)[number]
const THEMES = ['system', 'light', 'dark'] as const
const ORDERS_KEPT = 300
const FRESH_MS = 30_000

type OrderDo =
  | { do: 'open'; key?: string; page?: (typeof OPEN_PAGES)[number] }
  | { do: 'look'; key: string; color?: (typeof LOOK_COLORS)[number] | 'auto'; icon?: (typeof LOOK_ICONS)[number] | 'auto' }
  | { do: 'theme'; value: (typeof THEMES)[number] }
  | { do: 'sounds' | 'previews' | 'sidebar'; value: boolean }
  | { do: 'speed'; value: number }
  | { do: 'unread'; key: string }
export type AppOrder = OrderDo & { id: number; at: number }

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => list.some(x => x === v)

export function readOrder(m: Record<string, unknown>): OrderDo | string {
  const { key, page, color, icon, value } = m
  switch (m.do) {
    case 'open':
      if (typeof key === 'string' && key) return { do: 'open', key }
      return oneOf(OPEN_PAGES, page) ? { do: 'open', page } : `open takes a chat key, or a page: ${OPEN_PAGES.join(', ')}`
    case 'look': {
      if (typeof key !== 'string' || !key) return 'look takes the chat key'
      if (color !== undefined && color !== 'auto' && !oneOf(LOOK_COLORS, color)) return `color is auto or one of ${LOOK_COLORS.join(', ')}`
      if (icon !== undefined && icon !== 'auto' && !oneOf(LOOK_ICONS, icon)) return `icon is auto or one of ${LOOK_ICONS.join(', ')}`
      return color === undefined && icon === undefined ? 'look takes a color, an icon, or both' : { do: 'look', key, ...color !== undefined && { color }, ...icon !== undefined && { icon } }
    }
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
  const whole = before?.do === 'look' && order.do === 'look' ? { ...before, ...order } : order
  return [...list.filter(o => o !== before), { ...whole, id, at }].slice(-ORDERS_KEPT)
}

export const newOrders = (list: readonly AppOrder[], after: number, now: number): AppOrder[] =>
  list.filter(o => o.id > after && (o.do !== 'open' || now - o.at < FRESH_MS))
