import { validName } from './gate.ts'
import { FACTS, type FactKey } from './owner-profile.ts'

export type SettingsPatch = { name?: string; channel?: 'app' | 'slack'; phone?: string; notifications?: boolean; kageName?: string; gmailWatch?: boolean }
type ProfileEdit = { action: 'set'; key: FactKey; value: string } | { action: 'forget'; key: FactKey }

const NAME_MOST = 80
const PHONE = /^\+[1-9]\d{6,14}$/
const FIELDS = ['name', 'channel', 'phone', 'notifications', 'kageName', 'gmailWatch'] as const

const isFactKey = (k: unknown): k is FactKey => typeof k === 'string' && Object.hasOwn(FACTS, k)

export function parseSettingsPatch(body: unknown): SettingsPatch | string {
  if (typeof body !== 'object' || body === null || !Object.keys(body).length) return 'nothing to save'
  const given = body as Record<string, unknown>
  const unknown = Object.keys(given).find(k => !(FIELDS as readonly string[]).includes(k))
  if (unknown) return `${unknown} is not a setting the app may change`
  const out: SettingsPatch = {}
  const { name, channel, phone, notifications, kageName, gmailWatch } = given
  if (name !== undefined) {
    if (typeof name !== 'string' || !name.trim() || name.trim().length > NAME_MOST) return `name is 1 to ${NAME_MOST} characters`
    out.name = name.trim()
  }
  if (channel !== undefined) {
    if (channel !== 'app' && channel !== 'slack') return 'channel must be app or slack'
    out.channel = channel
  }
  if (phone !== undefined) {
    if (typeof phone !== 'string' || (phone.trim() !== '' && !PHONE.test(phone.trim()))) return 'phone is a number with a country code, like +15550100123, or empty to forget it'
    out.phone = phone.trim()
  }
  if (notifications !== undefined) {
    if (typeof notifications !== 'boolean') return 'notifications must be true or false'
    out.notifications = notifications
  }
  if (kageName !== undefined) {
    if (typeof kageName !== 'string' || !validName(kageName)) return 'kageName is 2 to 21 characters: a lowercase letter first, then lowercase letters, digits or hyphens'
    out.kageName = kageName
  }
  if (gmailWatch !== undefined) {
    if (typeof gmailWatch !== 'boolean') return 'gmailWatch must be true or false'
    out.gmailWatch = gmailWatch
  }
  return out
}

export function parseProfileEdit(body: unknown): ProfileEdit | string {
  if (typeof body !== 'object' || body === null) return 'say which fact to set or forget'
  const { action, key, value } = body as Record<string, unknown>
  if (!isFactKey(key)) return `key is one of ${Object.keys(FACTS).join(', ')}`
  if (action === 'forget') return { action, key }
  if (action !== 'set') return 'action is set or forget'
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return 'a value is needed to set a fact'
  if (key === 'phone' && !PHONE.test(text)) return 'phone is a number with a country code, like +15550100123'
  return { action, key, value: text }
}
