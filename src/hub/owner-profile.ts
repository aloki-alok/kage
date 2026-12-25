import type { WebClient } from '@slack/web-api'
import { log } from '../runtime/log.ts'
import { wahaOwnerPhone } from '../connectors/whatsapp-owner.ts'
import { parkable } from '../core/messages.ts'
import { ownerChannel } from '../core/owner-channel.ts'
import { slackFacts, forget, noteReply, ownerZone, parseProfile, prefill, profileBlock, record, waitsForHours, type FactKey, type Profile, type Source } from '../core/owner-profile.ts'
import type { Saved } from '../runtime/store.ts'

const PROFILE = 'owner-profile'
const HELD = 'owner-held'
const HELD_MAX = 50

export const ownerLine = (p: OwnerProfile, o: Omit<Parameters<typeof ownerChannel>[0], 'defer' | 'park'>) => ownerChannel({ ...o, defer: p.defer, park: p.park })

type OwnerProfile = ReturnType<typeof ownerProfile>

export function ownerProfile(o: { saved: Saved; say: (text: string, force?: boolean) => Promise<boolean>; now?: () => number }) {
  const now = o.now ?? Date.now
  let flushing = false
  let profile: Profile = parseProfile(o.saved.load(PROFILE))
  const held = (): string[] => (Array.isArray(o.saved.load(HELD)) ? (o.saved.load(HELD) as unknown[]).filter((t): t is string => typeof t === 'string') : [])
  const keep = (next: Profile) => { profile = next; o.saved.save(PROFILE, profile) }
  const waits = (text: string) => waitsForHours(profile, !parkable(text), now())
  return {
    get: () => profile,
    block: () => profileBlock(profile),
    set: (key: FactKey, value: string, source: Source) => keep(record(profile, key, value, source, now())),
    forget: (key: FactKey) => keep(forget(profile, key)),
    prefill: (facts: [FactKey, string][], source: Source) => keep(prefill(profile, facts, source, now())),
    spoke: (at: number) => keep(noteReply(profile, at, ownerZone(profile))),
    defer: waits,
    async park(text: string) {
      const q = [...held(), text]
      const over = q.length > HELD_MAX ? q.shift()! : undefined
      o.saved.save(HELD, q)
      if (over !== undefined && !await o.say(over, true)) o.saved.save(HELD, [over, ...held()])
    },
    async flush() {
      if (flushing || waitsForHours(profile, false, now())) return
      flushing = true
      try {
        for (let q = held(); q.length; q = held()) {
          const line = q[0]!
          if (!await o.say(line, true).catch(() => false)) return
          const rest = held()
          const at = rest.indexOf(line)
          if (at >= 0) rest.splice(at, 1)
          o.saved.save(HELD, rest)
        }
      } finally { flushing = false }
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
