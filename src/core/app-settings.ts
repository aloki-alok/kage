import { validName } from './gate.ts'
import { TALK_HOST, TALK_SPEEDS, TALK_VOICES, type TalkSpeed } from './talk.ts'
import { FACTS, type FactKey } from './owner-profile.ts'

type TalkVoice = (typeof TALK_VOICES)[number]
export type SettingsPatch = { name?: string; channel?: 'app' | 'slack'; phone?: string; notifications?: boolean; kageName?: string; gmailWatch?: boolean; talkOn?: boolean; talkVoice?: TalkVoice; talkHost?: string; talkSpeed?: TalkSpeed }
type ProfileEdit = { action: 'set'; key: FactKey; value: string } | { action: 'forget'; key: FactKey }

const NAME_MOST = 80
const PHONE = /^\+[1-9]\d{6,14}$/
const FIELDS = ['name', 'channel', 'phone', 'notifications', 'kageName', 'gmailWatch', 'talkOn', 'talkVoice', 'talkHost', 'talkSpeed'] as const

const isFactKey = (k: unknown): k is FactKey => typeof k === 'string' && Object.hasOwn(FACTS, k)

function talkFields({ talkOn, talkVoice, talkHost, talkSpeed }: Record<string, unknown>): Pick<SettingsPatch, 'talkOn' | 'talkVoice' | 'talkHost' | 'talkSpeed'> | string {
  if (talkOn !== undefined && typeof talkOn !== 'boolean') return 'talkOn must be true or false'
  const voice = TALK_VOICES.find(v => v === talkVoice)
  if (talkVoice !== undefined && !voice) return `talkVoice is one of ${TALK_VOICES.join(', ')}`
  if (talkHost !== undefined && (typeof talkHost !== 'string' || (talkHost.trim() !== '' && !TALK_HOST.test(talkHost.trim())))) return 'talkHost is a name you can ssh to, or empty for none'
  const speed = TALK_SPEEDS.find(v => v === talkSpeed)
  if (talkSpeed !== undefined && !speed) return `talkSpeed is one of ${TALK_SPEEDS.join(', ')}`
  return { ...speed && { talkSpeed: speed }, ...talkOn !== undefined && { talkOn }, ...voice && { talkVoice: voice }, ...typeof talkHost === 'string' && { talkHost: talkHost.trim() } }
}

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
  const talk = talkFields(given)
  return typeof talk === 'string' ? talk : { ...out, ...talk }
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
