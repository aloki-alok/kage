import type { WebClient } from '@slack/web-api'
import type { SlackLink } from '../connectors/slack/connect.ts'
import { wahaUrl } from '../connectors/whatsapp.ts'
import { wahaToOwner } from '../connectors/whatsapp-owner.ts'
import type { Config, Secrets } from '../core/config.ts'
import { cardPosted } from '../core/ledgers.ts'
import { noticeOf } from '../core/messages.ts'
import { postEvent } from '../core/post-kinds.ts'
import { approvalPreview } from '../core/preview.ts'
import type { appPresence } from '../runtime/app-presence.ts'
import type { deferredApprovals, liveApprovals } from '../runtime/deferred-approvals.ts'
import type { openLedgers } from '../runtime/ledger.ts'
import type { ownerNotes } from '../runtime/owner-notes.ts'
import type { Store } from '../runtime/store.ts'
import { appKept } from './app-keep.ts'
import { calmNotices, type Calm } from './calm.ts'
import { ownerLine, type ownerProfile } from './owner-profile.ts'
import type { waitingUpkeep } from './waiting-upkeep.ts'

const KEPT_NOTES = 'app-kept-notes'

type Noting = { config: Config; store: Store; notes: ReturnType<typeof ownerNotes>; ledgers: ReturnType<typeof openLedgers> }

type Parts = Noting & {
  secrets: Secrets
  Title: string
  NAME: string
  deferred: ReturnType<typeof deferredApprovals>
  live: ReturnType<typeof liveApprovals>
  upkeep: ReturnType<typeof waitingUpkeep>
  appOpen: ReturnType<typeof appPresence>
  profile: ReturnType<typeof ownerProfile>
  slack: SlackLink
  bot: WebClient
  off: object | undefined
  keepNote: (text: string) => boolean
  calm: Calm
}

export function appNotices({ config, store, notes, ledgers, hide }: Noting & { hide: (s: string) => string }) {
  const keepNote = (text: string) => {
    const kept = notes.add(text, Date.now())
    if (kept) ledgers.event(postEvent(`notice:${noticeOf(text)}`, 'owner', 'app'))
    return kept
  }
  const calm = calmNotices({
    hide,
    saved: store,
    on: () => config.owner?.notices !== 'all',
    now: Date.now,
    logged: (what, reach) => ledgers.event(postEvent(`notice:${what}`, reach, 'quiet')),
  })
  return { keepNote, calm }
}

function keptForApp({ config, store, deferred, live, appOpen, slack, keepNote }: Parts) {
  return appKept({
    channel: () => config.owner?.channel,
    present: appOpen.present,
    away: () => !!slack.afk?.away(),
    now: Date.now,
    open: id => [...deferred.open(Date.now()), ...live.open()].some(c => c.id === id),
    post: text => slack.notifyOwner(text, false),
    pending: {
      load: () => {
        const kept = store.load(KEPT_NOTES)
        return Array.isArray(kept) ? (kept as { at: number; text: string }[]) : []
      },
      save: list => store.save(KEPT_NOTES, list.length ? list : undefined),
    },
    save: keepNote,
  })
}

function cardsToRestore({ config, off, deferred, ledgers, upkeep, slack, bot }: Parts) {
  if (config.owner?.channel !== 'app' || off) return []
  const post = (text: string) => bot.chat.postMessage({ channel: slack.ids.botDm, text })
  return deferred
    .open(Date.now())
    .filter(c => !cardPosted(ledgers.text('posted'), c.id))
    .map(c => ({ id: c.id, post: () => upkeep.postKept({ id: c.id, tool: c.tool, preview: approvalPreview(c.tool, c.input) }, slack.ids.botDm, post) }))
}

export function ownerOutlets(parts: Parts) {
  const { config, secrets, Title, NAME, notes, ledgers, profile, slack, off, keepNote, calm } = parts
  const waOn = config.connectors?.whatsapp?.on !== false && !!secrets.waha?.WAHA_API_KEY
  const waha = () => (waOn ? { url: wahaUrl(config.connectors?.whatsapp?.wahaUrl), key: secrets.waha!.WAHA_API_KEY! } : undefined)
  const address = waha()
  const waSay = address && wahaToOwner(address.url, address.key, Title, NAME)
  const appKeep = keptForApp(parts)
  appKeep.restore(cardsToRestore(parts))
  const owner = ownerLine(profile, {
    quiet: calm.quiet,
    pick: () => (!off ? config.owner?.channel : config.owner?.channel === 'whatsapp' && waSay ? 'whatsapp' : 'app'),
    slack: slack.notifyOwner,
    app: off ? { holds: () => true, keep: keepNote } : { holds: appKeep.holds, keep: appKeep.note },
    ...(waSay && { whatsapp: waSay }),
    onWhatsapp: text => {
      notes.add(text, Date.now())
      ledgers.event(postEvent(`notice:${noticeOf(text)}`, 'owner', 'whatsapp'))
    },
  })
  return { waha, waSay, appKeep, owner }
}
