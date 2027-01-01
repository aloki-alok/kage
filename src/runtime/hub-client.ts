import { existsSync } from 'node:fs'
import { connect } from 'node:net'
import { RESTART_WAIT_MS } from '../core/app-contract.ts'

export const HUB_GONE: ReadonlySet<string> = new Set(['down', 'silent'])

const down = (unsent: boolean, blocked = false) => Object.assign(new Error('down'), { unsent, blocked })
const RESTARTS_WITHIN_MS = 60_000

export function askSocket<T>(SOCK: string, question: object, timeoutMs = 5000, gone?: AbortSignal): Promise<T> {
  return new Promise((res, rej) => {
    if (gone?.aborted) return rej(new Error('gone'))
    if (!existsSync(SOCK)) return rej(down(true))
    const s = connect(SOCK)
    let buf = '', reached = false
    gone?.addEventListener('abort', () => { s.destroy(); rej(new Error('gone')) }, { once: true })
    s.setTimeout(timeoutMs, () => { s.destroy(); rej(new Error('silent')) })
    s.on('connect', () => (reached = true) && s.write(JSON.stringify(question) + '\n'))
    s.on('data', b => {
      buf += b
      const i = buf.indexOf('\n')
      if (i < 0) return
      s.destroy()
      try { res(JSON.parse(buf.slice(0, i)) as T) } catch (badLine) { rej(badLine) }
    })
    s.on('error', (e: NodeJS.ErrnoException) => rej(down(!reached, e.code === 'EPERM' || e.code === 'EACCES')))
    s.on('close', () => rej(down(!reached)))
  })
}

export function throughRestart({ waitMs = RESTART_WAIT_MS, pauseMs = 500 } = {}) {
  const answered = new Map<string, number>()
  return async <T>(sock: string, question: object, gone?: AbortSignal, answerMs?: number): Promise<T> => {
    const until = Date.now() + waitMs
    for (;;) {
      try {
        const answer = await askSocket<T>(sock, question, answerMs, gone)
        answered.set(sock, Date.now())
        return answer
      } catch (e) {
        const restarting = (e as { unsent?: boolean }).unsent && Date.now() - (answered.get(sock) ?? -Infinity) < RESTARTS_WITHIN_MS
        if (!restarting || Date.now() >= until) throw e
        await new Promise(done => setTimeout(done, pauseMs))
      }
    }
  }
}
