import { FACTS, type FactKey, type Profile, type Source } from '../core/owner-profile.ts'
import { parseProfileEdit, parseSettingsPatch, type SettingsPatch } from '../core/app-settings.ts'
import type { Config } from '../core/config.ts'
import { readSettings, updateConfig } from '../runtime/config-files.ts'

type Deps = {
  envFile: string
  profile: { get: () => Profile; set: (k: FactKey, v: string, s: Source) => void; forget: (k: FactKey) => void }
  running: () => Config
  runner: () => { state: string; cause?: string }
  away: () => { on: boolean; until?: number }
}
type Applies = 'now' | 'when Kage is quiet'
type Saved = { field: keyof SettingsPatch; applies: Applies }
type Answer = { text: string } | { refused: string }

const PROFILE_FIELDS: Partial<Record<keyof SettingsPatch, FactKey>> = { name: 'name', phone: 'phone' }
const CONFIG_FIELDS = {
  home: { get: (c: Config) => c.owner?.channel, set: (c: Config, v: unknown): Config => ({ ...c, owner: { ...c.owner, channel: v as 'app' | 'slack' } }) },
  notifications: { get: (c: Config) => c.app?.notifications, set: (c: Config, v: unknown): Config => ({ ...c, app: { ...c.app, notifications: v as boolean } }) },
  kageName: { get: (c: Config) => c.name, set: (c: Config, v: unknown): Config => ({ ...c, name: v as string }) },
} as const

export function appSettings(d: Deps) {
  const fileConfig = () => { try { return readSettings(d.envFile).config } catch { return d.running() } }
  return {
    read() {
      const config = fileConfig(), running = d.running(), facts = d.profile.get().facts
      const waiting = (Object.keys(CONFIG_FIELDS) as (keyof typeof CONFIG_FIELDS)[]).filter(f => JSON.stringify(CONFIG_FIELDS[f].get(config)) !== JSON.stringify(CONFIG_FIELDS[f].get(running)))
      const run = d.runner()
      const signedIn = run.state === 'ready' ? true : run.state === 'failing' && run.cause === 'signed-out' ? false : null
      return {
        owner: { name: facts.name?.value ?? null, phone: facts.phone?.value ?? null, home: config.owner?.channel ?? null },
        kage: { name: config.name ?? null },
        notifications: config.app?.notifications ?? true,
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
      if (configFields.length) {
        try { updateConfig(d.envFile, c => configFields.reduce((next, f) => CONFIG_FIELDS[f].set(next, patch[f]), c)) } catch (e) { return { refused: (e as Error).message.replace(/^config\.json: /, '') } }
      }
      const saved: Saved[] = []
      for (const field of Object.keys(patch) as (keyof SettingsPatch)[]) {
        const fact = PROFILE_FIELDS[field]
        if (fact) {
          const value = patch[field] as string
          if (value) d.profile.set(fact, value, 'asked'); else d.profile.forget(fact)
        }
        saved.push({ field, applies: fact ? 'now' : 'when Kage is quiet' })
      }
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
