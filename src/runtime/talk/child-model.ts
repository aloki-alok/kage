import { fork, type ChildProcess } from 'node:child_process'

type Reply<R> = { ready?: true; id?: number; voice?: R; error?: string }
type Waiting<R> = { done: (voice: R) => void; fail: (e: Error) => void }
export type Limits = { program: string; loadMs: number; askMs: number }
export type ChildModel<A extends object, R> = { ask: (what: A) => Promise<R>; ready: () => Promise<void>; awake: () => boolean; close: () => void }

const shownToCaller = () => undefined

function started<A extends object, R>(model: string, { program, loadMs, askMs, stopped: why }: Limits & { stopped: string }, gone: () => void) {
  const waiting = new Map<number, Waiting<R>>(), child: ChildProcess = fork(program, [model], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  let last = 0, awake = false
  const up = Promise.withResolvers<void>()
  up.promise.catch(shownToCaller)
  const stopped = () => { awake = false; clearTimeout(slow); gone(); up.reject(new Error(why)); for (const w of waiting.values()) w.fail(new Error(why)); waiting.clear() }
  const stop = () => { stopped(); child.kill('SIGKILL') }
  const slow = setTimeout(stop, loadMs)
  child.on('error', stopped)
  child.on('exit', stopped)
  child.on('message', ({ ready, id, voice, error }: Reply<R>) => {
    if (ready) { awake = true; clearTimeout(slow); return up.resolve() }
    const mine = waiting.get(id!)
    waiting.delete(id!)
    if (voice) mine?.done(voice)
    else mine?.fail(new Error(error ?? why))
  })
  return {
    up: up.promise,
    stop,
    awake: () => awake,
    async ask(what: A) {
      await up.promise
      const late = setTimeout(stop, askMs)
      try { return await new Promise<R>((done, fail) => { const id = ++last; waiting.set(id, { done, fail }); child.send({ id, ...what }) }) } finally { clearTimeout(late) }
    },
  }
}

export function childModel<A extends object, R>({ fetched, ...limits }: Limits & { stopped: string; fetched: () => Promise<string> }): ChildModel<A, R> {
  type Running = ReturnType<typeof started<A, R>>
  let opening: Promise<Running> | undefined, running: Running | undefined
  function open() {
    if (opening) return opening
    const forget = () => { if (opening === mine) opening = running = undefined }
    const mine: Promise<Running> = fetched().then(model => {
      const next = started<A, R>(model, limits, forget)
      if (opening === mine) running = next
      return next
    }).catch((e: unknown) => { forget(); throw e })
    return opening = mine
  }
  return {
    ready: async () => (await open()).up,
    awake: () => running?.awake() ?? false,
    ask: async what => (await open()).ask(what),
    close() { const last = opening; opening = running = undefined; void last?.then(r => r.stop(), shownToCaller) },
  }
}
