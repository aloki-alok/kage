import { randomUUID } from 'node:crypto'
import type { WebClient } from '@slack/web-api'
import { noticeOf } from '../../core/messages.ts'
import { log } from '../../runtime/log.ts'
import type { Saved } from '../../runtime/store.ts'

const UNSENT = 'owner-unsent'
const MOST_UNSENT = 200
const ANSWER_WITHIN_MS = 10_000
export const SLACK_FAULTS = new Set(['internal_error', 'fatal_error', 'service_unavailable', 'ratelimited', 'rate_limited', 'request_timeout'])

type Line = { id: string; text: string }

const slackCode = (e: unknown) => (e as { data?: { error?: string } } | undefined)?.data?.error

export function ownerOutbox(o: { saved: Saved | undefined; post: (text: string) => Promise<unknown>; noted: (text: string) => void }) {
  let memory: Line[] = [], sending: Promise<void> | undefined
  const unsent = () => o.saved ? (o.saved.load(UNSENT) ?? []) as Line[] : memory
  const keep = (lines: Line[]) => o.saved ? o.saved.save(UNSENT, lines) : void (memory = lines)
  const refused = new Set<string>()

  async function send(text: string): Promise<'sent' | 'refused' | 'unreached'> {
    try { await o.post(text); return 'sent' } catch (e) {
      const code = slackCode(e)
      log('owner DM failed', code ?? e)
      return code && !SLACK_FAULTS.has(code) ? 'refused' : 'unreached'
    }
  }

  async function sendAll() {
    for (let next = unsent()[0]; next; next = unsent()[0]) {
      const went = await send(next.text)
      if (went === 'unreached') return
      if (went === 'refused') refused.add(next.id)
      keep(unsent().slice(1))
    }
  }

  const flush = () => sending ??= sendAll().finally(() => { sending = undefined })

  return {
    flush,
    async say(text: string, noted = true): Promise<boolean> {
      if (noted) o.noted(text)
      if (unsent().length >= MOST_UNSENT) return false
      const line = { id: randomUUID(), text }
      keep([...unsent(), line])
      let timer: NodeJS.Timeout | undefined
      await Promise.race([flush(), new Promise(r => { timer = setTimeout(r, ANSWER_WITHIN_MS).unref() })])
      clearTimeout(timer)
      return !refused.delete(line.id)
    },
  }
}

export function startOwnerOutbox(o: { bot: WebClient; dm: string; saved: Saved | undefined; hub: { noted?(text: string): void; sent?(kind: string, channel: string): void } }) {
  const box = ownerOutbox({
    saved: o.saved, noted: text => o.hub.noted?.(text),
    post: async text => {
      await o.bot.chat.postMessage({ channel: o.dm, text })
      try { o.hub.sent?.(`notice:${noticeOf(text)}`, o.dm) } catch (e) { log('could not record a notice that was sent', (e as Error).message) }
    },
  })
  setInterval(() => void box.flush(), 60_000).unref()
  return box.say
}
