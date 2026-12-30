import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { callTrouble } from '../../core/runner-health.ts'
import { claudeBin } from '../claude-bin.ts'
import { CLAUDE_MISSING } from '../claude-once.ts'
import { field, parsed } from './json.ts'

export type Brain = { think: (text: string, signal: AbortSignal) => AsyncIterable<string>; used: () => Used; fresh: () => boolean; forget: () => void }
export type Used = { answers: number; read: number; reused: number; wrote: number }

type Setup = { cwd: string; model: () => string; system: string; env: NodeJS.ProcessEnv; quietMs?: number }

const QUIET_MS = 20_000
const INTERRUPT_MS = 5_000
const ARGS = ['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose']

function claude(o: Setup, model: string, on: { said: (text: string) => void; done: (trouble: string | undefined, usage: unknown) => void; gone: (why: string) => void }) {
  const p: ChildProcessWithoutNullStreams = spawn(claudeBin(o.env), [...ARGS, '--model', model, '--system-prompt', o.system], { cwd: o.cwd, env: o.env })
  let why = 'Claude stopped. Say that again.', giveUp: ReturnType<typeof setTimeout> | undefined, refusal: string | undefined
  const troubleIn = (e: unknown) => callTrouble(refusal, !!o.env.CLAUDE_CODE_OAUTH_TOKEN) ?? `Claude could not answer: ${String(field(e, 'result') ?? field(e, 'subtype'))}`
  const over = () => { clearTimeout(giveUp); on.gone(why) }
  const watch = (ms = o.quietMs ?? QUIET_MS) => {
    clearTimeout(giveUp)
    giveUp = setTimeout(() => { why = 'Claude took too long to answer. Check the internet, then say that again.'; p.kill('SIGKILL'); over() }, ms)
  }
  p.stderr.on('data', c => { console.error(`kage talk, claude: ${String(c).trim()}`) })
  p.stdin.on('error', over)
  p.on('error', e => { if ('code' in e && e.code === 'ENOENT') why = CLAUDE_MISSING; over() })
  p.on('close', over)
  createInterface({ input: p.stdout }).on('line', l => {
    const e = parsed(l), said = field(field(field(e, 'event'), 'delta'), 'text'), refused = field(e, 'type') === 'assistant' && field(e, 'error')
    if (typeof refused === 'string') refusal = refused
    if (field(e, 'type') === 'stream_event' && typeof said === 'string') { watch(); on.said(said) }
    if (field(e, 'type') !== 'result') return
    clearTimeout(giveUp)
    on.done(field(e, 'is_error') ? troubleIn(e) : undefined, field(e, 'usage'))
    refusal = undefined
  })
  const send = (message: object) => { p.stdin.write(`${JSON.stringify(message)}\n`) }
  const control = (request: object) => send({ type: 'control_request', request_id: crypto.randomUUID(), request })
  control({ subtype: 'set_max_thinking_tokens', max_thinking_tokens: 0 })
  let now = model
  const tune = (next: string) => {
    if (next !== now) control({ subtype: 'set_model', model: next })
    now = next
  }
  return { watch, send, control, tune, stop: () => { clearTimeout(giveUp); p.kill() } }
}

function tokenCount() {
  const total: Used = { answers: 0, read: 0, reused: 0, wrote: 0 }
  return {
    total,
    add(usage: unknown) {
      const n = (name: string) => Number(field(usage, name) ?? 0), reused = n('cache_read_input_tokens')
      total.answers++
      total.reused += reused
      total.read += n('input_tokens') + n('cache_creation_input_tokens') + reused
      total.wrote += n('output_tokens')
    },
  }
}

export function openBrain(o: Setup): Brain {
  let live: ReturnType<typeof claude> | undefined
  let out: PassThrough | undefined
  let idle: Promise<void> = Promise.resolve()
  let settle = () => {}
  const tokens = tokenCount()

  function wake(model: string) {
    const born: ReturnType<typeof claude> = claude(o, model, {
      said: text => { if (live === born && out?.writable) out.write(text) },
      done: (trouble, usage) => {
        tokens.add(usage)
        if (live !== born) return
        if (trouble && out?.writable) out.destroy(new Error(trouble))
        else out?.end()
        settle()
      },
      gone: why => {
        if (live !== born) return
        live = undefined
        out?.destroy(new Error(why))
        settle()
      },
    })
    return born
  }

  async function* think(text: string, signal: AbortSignal) {
    for (let before = idle; ; before = idle) { await before; if (before === idle) break }
    if (signal.aborted) return
    const model = o.model(), to = live ??= wake(model)
    to.tune(model)
    const mine = new PassThrough({ objectMode: true })
    out = mine
    idle = new Promise(r => { settle = r })
    to.watch()
    const cut = () => {
      if (mine.writableEnded) return
      mine.end()
      to.watch(Math.min(o.quietMs ?? QUIET_MS, INTERRUPT_MS))
      to.control({ subtype: 'interrupt' })
    }
    signal.addEventListener('abort', cut, { once: true })
    to.send({ type: 'user', message: { role: 'user', content: text } })
    try {
      for await (const d of mine) { if (signal.aborted) return; yield String(d) }
    } finally { signal.removeEventListener('abort', cut) }
  }

  const forget = () => {
    const old = live
    live = undefined
    old?.stop()
    out?.end()
    settle()
  }
  return { think, used: () => tokens.total, fresh: () => live === undefined, forget }
}
