import { validName } from './gate.ts'
import { TALK_FOLDER, TALK_HOST, TALK_LANGUAGE, TALK_LIMITS, TALK_MODEL, TALK_VOICES, type TalkVoice } from './talk-options.ts'
import { FACTS, type FactKey } from './owner-profile.ts'

type TalkPatch = { talkOn?: boolean; talkVoice?: TalkVoice; talkHost?: string; talkLanguage?: string; talkFolder?: string; talkModel?: string; talkPerHour?: number; talkKeepWarm?: number }
export type SettingsPatch = { name?: string; channel?: 'app' | 'slack'; phone?: string; notifications?: boolean; kageName?: string; gmailWatch?: boolean } & TalkPatch
type ProfileEdit = { action: 'set'; key: FactKey; value: string } | { action: 'forget'; key: FactKey }

const NAME_MOST = 80
const PHONE = /^\+[1-9]\d{6,14}$/
const FIELDS = ['name', 'channel', 'phone', 'notifications', 'kageName', 'gmailWatch'] as const

const isFactKey = (k: unknown): k is FactKey => typeof k === 'string' && Object.hasOwn(FACTS, k)

const words = (shape: RegExp, why: string) => ({ ok: (v: unknown) => typeof v === 'string' && (v.trim() === '' || shape.test(v.trim())), why })
const oneOf = (most: readonly string[]) => ({ ok: (v: unknown) => most.some(m => m === v), why: `is one of ${most.join(', ')}` })
const whole = ({ min, max }: { min: number; max: number }) => ({ ok: (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max, why: `is a whole number from ${min} to ${max}` })
const TALK_FIELDS: Record<keyof TalkPatch, { ok: (v: unknown) => boolean; why: string }> = {
  talkOn: { ok: v => typeof v === 'boolean', why: 'must be true or false' },
  talkVoice: oneOf(TALK_VOICES),
  talkHost: words(TALK_HOST, 'is a name you can ssh to, or empty for none'),
  talkLanguage: words(TALK_LANGUAGE, 'is a language like en_IN, or empty for the one this Mac uses'),
  talkFolder: words(TALK_FOLDER, 'is a folder inside your home folder on the voice computer, or empty for the usual one'),
  talkModel: words(TALK_MODEL, 'is a Claude model, or empty for the usual one'),
  talkPerHour: whole(TALK_LIMITS.perHour),
  talkKeepWarm: whole(TALK_LIMITS.keepWarm),
}

function talkFields(given: Record<string, unknown>): TalkPatch | string {
  const sent = Object.entries(TALK_FIELDS).filter(([k]) => given[k] !== undefined)
  const wrong = sent.find(([k, field]) => !field.ok(given[k]))
  if (wrong) return `${wrong[0]} ${wrong[1].why}`
  return Object.fromEntries(sent.map(([k]) => [k, typeof given[k] === 'string' ? given[k].trim() : given[k]]))
}

export function parseSettingsPatch(body: unknown): SettingsPatch | string {
  if (typeof body !== 'object' || body === null || !Object.keys(body).length) return 'nothing to save'
  const given = body as Record<string, unknown>
  const unknown = Object.keys(given).find(k => !(FIELDS as readonly string[]).includes(k) && !Object.hasOwn(TALK_FIELDS, k))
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

const ON_SCREEN: Record<string, string> = {
  name: 'Your name', kageName: 'The name', phone: 'The phone', channel: 'Questions go to', talkVoice: 'Voice', talkHost: 'Voice computer',
  talkLanguage: 'Language', talkFolder: 'Voice folder', talkModel: 'Talking model', talkPerHour: 'Hourly limit', talkKeepWarm: 'Keep voice ready',
}

export function whyNotSaved(action: string, body: unknown): string | undefined {
  const why = action === 'settings-save' ? parseSettingsPatch(body) : undefined
  if (typeof why !== 'string') return undefined
  const key = why.split(' ', 1)[0]!, label = Object.hasOwn(ON_SCREEN, key) ? ON_SCREEN[key] : undefined
  return label && `${label}${why.slice(key.length)}`
}
