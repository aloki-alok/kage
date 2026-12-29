import { withBrief } from '../core/ask-brief.ts'
import type { WebClient } from '@slack/web-api'
import { localClients, localSlack, type Keep } from '../connectors/slack/absent.ts'
import type { SlackLink } from '../connectors/slack/connect.ts'
import { LOCAL_DM, slackRefusal, type SlackSetup } from '../core/slack-setup.ts'
import { MAIN_CHAT } from '../core/conversations.ts'
import { appWaitingRow, openWaiting } from '../core/ledgers.ts'
import { log } from '../runtime/log.ts'
import { writeSlackStatus } from '../connectors/slack/socket.ts'
import { secretAnswers } from '../runtime/config-files.ts'
import { retrySecrets } from './secret-retry.ts'
import type { Ledgers } from '../runtime/ledger.ts'
import type { Store } from '../runtime/store.ts'

type SlackSide = { slack: SlackLink; bot: WebClient; user: WebClient; off?: { trouble?: string } }
type Options = {
  setup: SlackSetup; dir: string; name: string; keep: Keep
  store: Pick<Store, 'conversation' | 'rechat' | 'load' | 'save'>; ledgers: Pick<Ledgers, 'add' | 'text'>
  live: () => Promise<Omit<SlackSide, 'off'>>
  reach?: () => Promise<boolean>; pause?: (ms: number) => Promise<void>
  back: () => void; later?: Parameters<typeof retrySecrets>[0]['later']
}

const TOLD = 'slack-off-told'
const notice = (trouble: string | undefined) => trouble
  ? `Slack is set up but not connected: ${trouble}. Kage runs in the app until this is fixed.`
  : 'Slack is disconnected. Kage runs in the app now.'

function tell(o: Options, text: string) {
  if (o.store.load(TOLD) !== text && o.keep(text)) o.store.save(TOLD, text)
}

function without(o: Options, trouble?: string): SlackSide {
  const dm = o.store.conversation(MAIN_CHAT)?.conversation.chat ?? LOCAL_DM
  if (trouble) log(`Slack is off: ${trouble}`)
  if (trouble || dm !== LOCAL_DM) tell(o, notice(trouble))
  return { ...localClients({ dm, keep: o.keep }), slack: localSlack({ dir: o.dir, name: o.name, dm, keep: o.keep, trouble }), off: trouble ? { trouble } : {} }
}

function moveMainChat({ store, ledgers }: Options, dm: string) {
  if (store.conversation(MAIN_CHAT)?.conversation.chat !== LOCAL_DM) return
  const from = `${LOCAL_DM}:`, to = `${dm}:`, open = openWaiting(ledgers.text('waiting'))
  for (const q of open.filter(q => q.thread === from)) {
    const moved = q.app ? appWaitingRow('open', to, q.what, q.options)
      : ['open', to, q.link, q.what, q.kind ?? '', q.reach ?? '', q.who ?? '', q.would ?? '', q.draft ?? '', q.like ?? '', q.options ? JSON.stringify(q.options) : '', '', q.pull ?? '', q.stopsJob ?? '']
    if (!open.some(x => x.thread === to && x.what === q.what)) ledgers.add('waiting', withBrief(moved, q.brief))
    ledgers.add('waiting', ['expired', from, '', q.what])
  }
  store.rechat(LOCAL_DM, dm)
}

export function slackSignIn(off: SlackSide['off'], restart: () => void) {
  const atStart: { slack?: string } = off?.trouble ? { slack: off.trouble } : {}
  let again = false
  return {
    atStart,
    trouble: () => again ? {} : atStart,
    done(state: 'on' | 'unset') {
      if (state !== 'on' || !atStart.slack) return
      again = true
      restart()
    },
  }
}

const GAVE_UP = 'Slack is still off: its command in secrets.json kept failing. Fix the command, then restart Kage.'

function partial(o: Options, { reason, retry }: { reason: string; retry?: string[] }): SlackSide {
  if (!retry) return without(o, reason)
  retrySecrets({ commands: retry, run: secretAnswers, later: o.later, back: o.back, gaveUp: () => void o.keep(GAVE_UP) })
  return without(o, `${reason}. Kage tries it again by itself`)
}

const REACH_EVERY_MS = 5_000
const sleep = (ms: number) => new Promise<void>(done => setTimeout(done, ms))

async function untilReached(o: Options, reach: () => Promise<boolean>) {
  if (await reach()) return
  const pause = o.pause ?? sleep
  writeSlackStatus(o, 'waiting')
  log('Slack cannot be reached from this computer, so Kage waits for it and tries every few seconds')
  do await pause(REACH_EVERY_MS); while (!await reach())
  log('Slack answers again')
}

export async function slackSide(o: Options): Promise<SlackSide> {
  if (o.setup.kind === 'partial') return partial(o, o.setup)
  if (o.setup.kind === 'none') return without(o)
  if (o.reach) await untilReached(o, o.reach)
  try {
    const side = await o.live()
    moveMainChat(o, side.slack.ids.botDm)
    o.store.save(TOLD, undefined)
    return side
  } catch (e) {
    const trouble = slackRefusal(e)
    if (!trouble) throw e
    return without(o, trouble)
  }
}
