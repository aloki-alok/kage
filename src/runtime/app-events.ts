import type { ServerResponse } from 'node:http'
import { APP_STREAMED, type AppQuestion } from '../core/app-contract.ts'
import { askSocket, HUB_GONE } from './hub-client.ts'

type Events = { sock: string; readToken: string; reveals: (body: string) => boolean; everyMs: number }

const line = (question: AppQuestion, data: string) => `event: ${question}\ndata: ${data}\n\n`

async function answerOf(o: Events, question: AppQuestion): Promise<string> {
  try {
    const body = JSON.stringify(await askSocket<object>(o.sock, { type: question, readToken: o.readToken, watching: true }))
    return o.reveals(body) ? JSON.stringify({ type: question, error: 'the hub answered with something the page may not see' }) : body
  } catch (e) {
    if (HUB_GONE.has((e as Error).message)) return JSON.stringify({ type: question, error: 'Kage is not running' })
    console.error('kage app events:', question, (e as Error).name, (e as Error).message)
    return JSON.stringify({ type: question, error: 'the hub answered with something the app cannot read' })
  }
}

export function appEvents(o: Events) {
  const pages = new Set<ServerResponse>()
  const last = new Map<AppQuestion, string>()
  let timer: NodeJS.Timeout | undefined, polling = false

  async function poll() {
    if (polling) return
    polling = true
    try {
      for (const question of APP_STREAMED) {
        const data = await answerOf(o, question)
        if (last.get(question) === data) continue
        last.set(question, data)
        for (const page of pages) page.write(line(question, data))
      }
    } finally { polling = false }
  }

  const stop = () => { clearInterval(timer); timer = undefined; last.clear() }

  return {
    open(page: ServerResponse) {
      for (const [question, data] of last) page.write(line(question, data))
      pages.add(page)
      page.on('close', () => { pages.delete(page); if (!pages.size) stop() })
      if (timer) return
      timer = setInterval(() => void poll(), o.everyMs)
      void poll()
    },
    close: stop,
  }
}
