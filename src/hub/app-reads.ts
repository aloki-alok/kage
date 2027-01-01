import { threadRows } from '../core/board.ts'
import { maskKnownSecrets } from '../core/chat.ts'
import type { Config } from '../core/config.ts'
import { handledRows } from '../core/handled.ts'
import { lately, waitingRows } from '../core/ledgers.ts'
import type { Dispatcher } from '../core/sessions.ts'
import { kageletInfo, spendNow } from '../runtime/app-details.ts'
import { cardList, chatReader, masker, noteList } from '../runtime/chat-page.ts'
import type { hubFiles } from '../runtime/config-files.ts'
import type { deferredApprovals, liveApprovals } from '../runtime/deferred-approvals.ts'
import { openTurns } from '../runtime/open-turns.ts'
import { owedTasks } from '../runtime/limit-pause.ts'
import { lostTasks } from '../runtime/lost-runs.ts'
import { kageletListRows, kageletsDir, readKagelets } from '../runtime/kagelets/files.ts'
import type { openLedgers } from '../runtime/ledger.ts'
import { messageSearch } from '../runtime/message-search.ts'
import type { ownerNotes } from '../runtime/owner-notes.ts'
import type { ToSession } from '../runtime/protocol.ts'
import { scheduleRowsIn } from '../runtime/schedule-list.ts'
import type { listenForSessions } from '../runtime/session-link.ts'
import type { Store } from '../runtime/store.ts'
import { savedThreadsIn } from '../runtime/thread-list.ts'
import type { threadMeta } from '../runtime/thread-meta.ts'
import { previewCut, type failedReader, type previewReader, type topicReader } from '../runtime/topics.ts'
import type { appHands } from './app-hands.ts'
import type { appKept } from './app-keep.ts'
import type { load } from './config.ts'
import type { hubKagelets } from './kagelets.ts'
import type { agentCommands } from './agent-commands.ts'
import type { ownerCommands } from './owner-commands.ts'
import { hubPermissions } from './permissions.ts'
import type { slackSide } from './slack-side.ts'

export type Hands = Partial<Parameters<typeof listenForSessions>[2]>
export type Shelves = { DIR: string; ledgers: ReturnType<typeof openLedgers> }

export function kageletShelves({ DIR, ledgers }: Shelves, now: number, running?: ReadonlySet<string>) {
  const files = readKagelets(kageletsDir(DIR))
  return { kagelets: kageletListRows(files, ledgers, now, false, running), archivedKagelets: kageletListRows(files, ledgers, now, true, running) }
}

type ReadParts = Shelves & {
  HUB: ReturnType<typeof hubFiles>
  PROJECT: string
  OWNER_KEY: string
  secrets: ReturnType<typeof load>['secrets']
  config: Config
  slack: Awaited<ReturnType<typeof slackSide>>['slack']
  d: Dispatcher<ToSession>
  store: Store
  deferred: ReturnType<typeof deferredApprovals>
  live: ReturnType<typeof liveApprovals>
  notes: ReturnType<typeof ownerNotes>
  appKeep: ReturnType<typeof appKept>
  hands: ReturnType<typeof appHands>
  commands: ReturnType<typeof ownerCommands>
  agents: ReturnType<typeof agentCommands>
  threadMeta: ReturnType<typeof threadMeta>
  kag: ReturnType<typeof hubKagelets>
  topics: ReturnType<typeof topicReader>
  previews: ReturnType<typeof previewReader>
  faileds: ReturnType<typeof failedReader>
  sessionKeys: () => string[]
  placeOf: (key: string) => string
}

type Hide = (s: string) => string
type KageletRows = ReturnType<typeof kageletListRows>

const hiddenKagelets = (rows: KageletRows, hide: Hide): KageletRows => rows.map(r => ({
  ...r,
  ...r.error && { error: hide(r.error) },
  ...r.why && { why: hide(r.why) },
  ...r.takes && { takes: hide(r.takes) },
  ...r.modelWhy && { modelWhy: hide(r.modelWhy) },
  ...r.result && { result: { ...r.result, summary: hide(r.result.summary), ...r.result.needs && { needs: hide(r.result.needs) } } },
}))

function jobList(parts: ReadParts) {
  const { HUB, OWNER_KEY, secrets, sessionKeys, d, placeOf } = parts
  const mask = masker({ ownerKey: OWNER_KEY, secrets }, sessionKeys())
  const now = Date.now()
  const running = new Set(
    d
      .status(now)
      .live.filter(l => l.state !== 'quiet')
      .map(l => l.key),
  )
  const jobs = scheduleRowsIn(HUB.db, placeOf, now, running, mask).map(j => ({ ...j, place: mask(j.place), model: j.model && mask(j.model), trigger: j.trigger && mask(j.trigger), blocked: j.blocked.map(mask) }))
  const { kagelets, archivedKagelets } = kageletShelves(parts, now, running)
  return { jobs, kagelets: hiddenKagelets(kagelets, mask), archivedKagelets: hiddenKagelets(archivedKagelets, mask) }
}

function threadList({ HUB, OWNER_KEY, secrets, sessionKeys, d, store, threadMeta, topics, previews, faileds }: ReadParts) {
  const mask = masker({ ownerKey: OWNER_KEY, secrets }, sessionKeys())
  return threadRows(
    savedThreadsIn(HUB.db).map(t => ({ ...t, place: mask(t.place), topic: t.topic && mask(t.topic) })),
    d.status(Date.now()),
    k => {
      const id = d.idOf(k)
      const topic = id ? topics(id, Date.now(), mask) : undefined
      if (topic) store.setTopic(k, topic)
      return topic
    },
    Object.fromEntries(Object.entries(threadMeta.table()).map(([k, m]) => [k, { ...m, ...m.title && { title: mask(m.title) } }])),
    k => {
      const id = d.idOf(k)
      const raw = id ? previews(id) : undefined
      return raw ? { preview: previewCut(mask(raw.line).split('\n')[0]!.trim()), replyAt: raw.replyAt } : undefined
    },
    k => {
      const id = d.idOf(k)
      return id ? faileds(id) : undefined
    },
  )
}

export function rowHands(parts: ReadParts) {
  const { ledgers, placeOf, hands } = parts
  const waitingSoon = lately(5_000, text => {
    const mask = masker({ ownerKey: parts.OWNER_KEY, secrets: parts.secrets }, parts.sessionKeys(), maskKnownSecrets)
    return waitingRows(text, placeOf).map(row => {
      const alertQuestion = mask(row.what)
      return alertQuestion === row.what ? row : { ...row, alertQuestion }
    })
  }),
    handledSoon = lately(5_000, text => handledRows(text, placeOf, Date.now()))
  return {
    threads: () => threadList(parts),
    waiting: () => waitingSoon(ledgers.text('waiting')),
    handled: () => handledSoon(ledgers.text('waiting')),
    orders: hands.orders,
    jobRows: () => jobList(parts),
  } satisfies Hands
}

export function chatHands({ HUB, DIR, PROJECT, OWNER_KEY, secrets, d, sessionKeys }: ReadParts) {
  return {
    chat: chatReader({
      project: PROJECT,
      shots: `${DIR}/files/shots`,
      files: `${DIR}/files`,
      idOf: k => d.idOf(k),
      keys: sessionKeys,
      ownerKey: OWNER_KEY,
      secrets,
    }),
    search: messageSearch({
      project: PROJECT,
      keys: () =>
        savedThreadsIn(HUB.db)
          .map(t => t.key)
          .filter(k => !k.includes('#side-dream') && !k.includes('#side-kdream-')),
      idOf: k => d.idOf(k),
      ownerKey: OWNER_KEY,
      secrets,
    }),
  } satisfies Hands
}

export const stepsLeft = (store: Pick<Store, 'load' | 'save'>) => [...openTurns(store).left(), ...owedTasks(store), ...lostTasks(store)].filter(t => t.task.ownerAnswer).map(t => t.key)

export function detailHands(parts: ReadParts) {
  const { DIR, OWNER_KEY, secrets, config, ledgers, store, kag, commands, placeOf, deferred, live, appKeep, notes, sessionKeys, slack } = parts
  return {
    permissions: hubPermissions({ store, kagelets: kag, relay: commands.relay, placeOf, config: () => config, cwd: process.cwd() }),
    answering: () => stepsLeft(store),
    cards: cardList({ open: () => [...deferred.open(Date.now()).map(c => ({ ...c, held: true as const })), ...live.open()], ownerKey: OWNER_KEY, secrets, placeOf }),
    notes: () => {
      appKeep.shown()
      return noteList({ list: () => notes.list(Date.now()), keys: sessionKeys, ownerKey: OWNER_KEY, secrets })()
    },
    kageletInfo: (name: string) =>
      kageletInfo({
        dir: kageletsDir(DIR),
        ledgers: { runs: ledgers.text('runs'), costs: ledgers.text('costs'), reports: ledgers.text('reports') },
        mask: masker({ ownerKey: OWNER_KEY, secrets }, sessionKeys()),
        now: Date.now(),
      })(name),
    spend: () => spendNow(ledgers.text('costs'), Date.now()),
    people: () => slack.nameMap?.() ?? {},
  } satisfies Hands
}
