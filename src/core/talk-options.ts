export const MAC_STYLES = { 'mac-3': 2, 'mac-4': 3, 'mac-5': 4, 'mac-6': 5, 'mac-7': 6, mac: 7, 'mac-9': 8, 'mac-10': 9 } as const
type MacVoice = keyof typeof MAC_STYLES
const MAC_VOICES = Object.keys(MAC_STYLES) as MacVoice[]
const HOST_VOICES = ['aiden', 'serena'] as const
export const RETIRED_VOICES: readonly unknown[] = ['dylan', 'sohee', 'ryan', 'uncle_fu', 'ono_anna', 'eric', 'vivian']
export type HostVoice = (typeof HOST_VOICES)[number]
export type TalkVoice = MacVoice | HostVoice
export const TALK_VOICES: readonly [TalkVoice, ...TalkVoice[]] = [...HOST_VOICES, ...MAC_VOICES]
export const isMacVoice = (voice: TalkVoice): voice is MacVoice => voice in MAC_STYLES
export const VOICE_NAMES: Record<TalkVoice, string> = { aiden: 'Aiden', serena: 'Serena', 'mac-3': 'Mac 3', 'mac-4': 'Mac 4', 'mac-5': 'Mac 5', 'mac-6': 'Mac 6', 'mac-7': 'Mac 7', mac: 'Mac 8', 'mac-9': 'Mac 9', 'mac-10': 'Mac 10' }
export const HINDI_AND_ENGLISH = 'mul_IN'
export const TALK_LANGUAGE = /^[a-z]{2,3}([-_][A-Z]{2})?$/
export const TALK_HOST = /^[A-Za-z0-9][\w.@-]{0,99}$/
export const TALK_FOLDER = /^(?!.*\.\.)[A-Za-z0-9][\w./-]{0,199}$/
export const TALK_MODEL = /^[A-Za-z][\w.[\]-]{0,79}$/
export const TALK_DEFAULTS = { folder: 'kage-voice', model: 'sonnet', perHour: 300, keepWarm: 10 } as const
export const TALK_LIMITS = { perHour: { min: 1, max: 5000 }, keepWarm: { min: 1, max: 1440 } } as const
