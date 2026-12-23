import { FACTS, type FactKey, type Profile, type Source } from '../core/owner-profile.ts'
import { parseProfileEdit, parseSettingsPatch, type SettingsPatch } from '../core/app-settings.ts'
import { talkSpeed } from '../core/talk.ts'
import type { Config } from '../core/config.ts'
import { readSettings, updateConfig } from '../runtime/config-files.ts'

type Deps = {
  envFile: string
  profile: { get: () => Profile; set: (k: FactKey, v: string, s: Source) => void; forget: (k: FactKey) => void }
  running: () => Config
  runner: () => { state: string; cause?: string }
  away: () => { on: boolean; until?: number }
  platform?: NodeJS.Platform
}
type Applies = 'now' | 'when Kage is quiet'
type Saved = { field: keyof SettingsPatch; applies: Applies }
type Fact = NonNullable<Profile['facts'][FactKey]>
type Answer = { text: string } | { refused: string }

const PROFILE_FIELDS: Partial<Record<keyof SettingsPatch, FactKey>> = { name: 'name', phone: 'phone' }
const CONFIG_FIELDS = {
  channel: { get: (c: Config) => c.owner?.channel, set: (c: Config, v: unknown): Config => ({ ...c, owner: { ...c.owner, channel: v as 'app' | 'slack' } }) },
  notifications: { get: (c: Config) => c.app?.notifications, set: (c: Config, v: unknown): Config => ({ ...c, app: { ...c.app, notifications: v as boolean } }) },
  gmailWatch: { get: (c: Config) => c.connectors?.google?.watch ?? false, set: (c: Config, v: unknown): Config => ({ ...c, connectors: { ...c.connectors, google: { ...c.connectors?.google, watch: v as boolean } } }) },
  kageName: { get: (c: Config) => c.name, set: (c: Config, v: unknown): Config => ({ ...c, name: v as string }) },
  talkOn: { get: (c: Config) => c.talk?.on, set: (c: Config, v: unknown): Config => ({ ...c, talk: { ...c.talk, on: v as boolean } }) },
  talkVoice: { get: (c: Config) => c.talk?.voice, set: (c: Config, v: unknown): Config => ({ ...c, talk: { ...c.talk, voice: v as NonNullable<Config['talk']>['voice'] } }) },
  talkSpeed: { get: (c: Config) => c.talk?.speed, set: (c: Config, v: unknown): Config => ({ ...c, talk: { ...c.talk, speed: v as NonNullable<Config['talk']>['speed'] } }) },
  talkHost: { get: (c: Config) => c.talk?.host, set: (c: Config, v: unknown): Config => ({ ...c, talk: { ...c.talk, host: v as string || null } }) },
} as const

const READ_EACH_TALK: ReadonlySet<keyof SettingsPatch> = new Set(['talkOn', 'talkVoice', 'talkHost', 'talkSpeed'])

export function appSettings(d: Deps) {
  const fileConfig = () => { try { return readSettings(d.envFile).config } catch { return d.running() } }
  return {
    read() {
      const config = fileConfig(), running = d.running(), facts = d.profile.get().facts
      const waiting = (Object.keys(CONFIG_FIELDS) as (keyof typeof CONFIG_FIELDS)[]).filter(f => !READ_EACH_TALK.has(f) && JSON.stringify(CONFIG_FIELDS[f].get(config)) !== JSON.stringify(CONFIG_FIELDS[f].get(running)))
      const run = d.runner()
      const signedIn = run.state === 'ready' ? true : run.state === 'failing' && run.cause === 'signed-out' ? false : null
      return {
        owner: { name: facts.name?.value ?? null, phone: facts.phone?.value ?? null, channel: config.owner?.channel ?? null },
        kage: { name: config.name ?? null },
        notifications: config.app?.notifications ?? true,
        gmailWatch: config.connectors?.google?.watch ?? false,
        talk: { on: (d.platform ?? process.platform) === 'darwin' && config.talk?.on !== false, voice: config.talk?.voice ?? (config.talk?.host ? 'aiden' : 'mac'), host: config.talk?.host ?? null, speed: talkSpeed(config.talk ?? {}) },
        away: d.away(),
        claude: { signedIn, ...run.cause && { problem: run.cause } },
        profile: (Object.keys(FACTS) as FactKey[]).flatMap(key => facts[key] ? [{ key, label: FACTS[key], value: facts[key].value, source: facts[key].source }] : []),
        waiting,
      }
    },
    save(body: unknown): { ok: true; saved: Saved[] } | { refused: string } {
      const patch = parseSettingsPatch(body)
      if (typeof patch === 'string') return { refused: patch }
      const configFields = (Object.keys(CONFIG_FIELDS) as (keyof typeof CONFIG_FIELDS)[]).filter(f => patch[f] !== undefined)
      const facts = (Object.keys(PROFILE_FIELDS) as (keyof SettingsPatch)[]).filter(f => patch[f] !== undefined)
      const before = Object.fromEntries(facts.map(f => [PROFILE_FIELDS[f]!, d.profile.get().facts[PROFILE_FIELDS[f]!]]))
      const restore = () => {
        for (const [key, old] of Object.entries(before) as [FactKey, Fact | undefined][]) {
          d.profile.forget(key)
          if (old) d.profile.set(key, old.value, old.source)
        }
      }
      try {
        for (const f of facts) {
          const value = patch[f] as string, key = PROFILE_FIELDS[f]!
          if (value) d.profile.set(key, value, 'asked'); else d.profile.forget(key)
        }
        if (configFields.length) updateConfig(d.envFile, c => configFields.reduce((next, f) => CONFIG_FIELDS[f].set(next, patch[f]), c))
      } catch (e) {
        let lost = ''
        try { restore() } catch (r) { lost = `. The profile could not be restored: ${(r as Error).message}` }
        return { refused: `${(e as Error).message.replace(/^config\.json: /, '')}${lost}` }
      }
      const saved: Saved[] = (Object.keys(patch) as (keyof SettingsPatch)[]).map(field => ({ field, applies: PROFILE_FIELDS[field] || READ_EACH_TALK.has(field) ? 'now' : 'when Kage is quiet' }))
      return { ok: true, saved }
    },
    profile(body: unknown): Answer {
      const edit = parseProfileEdit(body)
      if (typeof edit === 'string') return { refused: edit }
      if (edit.action === 'forget') { d.profile.forget(edit.key); return { text: `Forgot ${FACTS[edit.key]}.` } }
      d.profile.set(edit.key, edit.value, 'asked')
      return { text: `Saved ${FACTS[edit.key]}.` }
    },
  }
}
