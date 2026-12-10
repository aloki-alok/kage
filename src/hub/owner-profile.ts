import type { WebClient } from '@slack/web-api'
import { log } from '../runtime/log.ts'
import { wahaOwnerPhone } from '../connectors/whatsapp.ts'
import { noticeKind } from '../core/messages.ts'
import { slackFacts, forget, noteReply, ownerZone, parseProfile, prefill, profileBlock, record, waitsForHours, type FactKey, type Profile, type Source } from '../core/owner-profile.ts'
import type { Saved } from '../runtime/store.ts'

const PROFILE = 'owner-profile'
const HELD = 'owner-held'
const HELD_MAX = 50

export type OwnerProfile = ReturnType<typeof ownerProfile>

export function ownerProfile(o: { saved: Saved; say: (text: string) => Promise<boolean>; now?: () => number }) {
  const now = o.now ?? Date.now
  let profile: Profile = parseProfile(o.saved.load(PROFILE))
  const held = (): string[] => (Array.isArray(o.saved.load(HELD)) ? (o.saved.load(HELD) as unknown[]).filter((t): t is string => typeof t === 'string') : [])
  const keep = (next: Profile) => { profile = next; o.saved.save(PROFILE, profile) }
  const waits = (text: string) => waitsForHours(profile, noticeKind(text) === 'incident', now())
  return {
    get: () => profile,
    block: () => profileBlock(profile),
    set: (key: FactKey, value: string, source: Source) => keep(record(profile, key, value, source, now())),
    forget: (key: FactKey) => keep(forget(profile, key)),
    prefill: (facts: [FactKey, string][], source: Source) => keep(prefill(profile, facts, source, now())),
    spoke: (at: number) => keep(noteReply(profile, at, ownerZone(profile))),
    defer: waits,
    park: (text: string) => o.saved.save(HELD, [...held(), text].slice(-HELD_MAX)),
    async flush() {
      const text = held()
      if (!text.length || waitsForHours(profile, false, now())) return
      o.saved.save(HELD, [])
      for (const t of text) await o.say(t)
    },
  }
}

export async function prefillOwnerProfile(p: OwnerProfile, from: { user: WebClient; ownerId: string; whatsapp?: { url: string; key: string } }) {
  p.prefill([['timezone', Intl.DateTimeFormat().resolvedOptions().timeZone]], 'this Mac')
  const u = await from.user.users.info({ user: from.ownerId }).catch(e => { log('owner profile: Slack read failed', e?.data?.error ?? e); return null })
  p.prefill(slackFacts(u?.user as Parameters<typeof slackFacts>[0]), 'Slack profile')
  const phone = from.whatsapp && await wahaOwnerPhone(from.whatsapp.url, from.whatsapp.key)
  if (phone) p.prefill([['phone', phone]], 'WhatsApp')
}
