import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { CLAUDE_MISSING } from '../claude-once.ts'
import { field, parsed } from './json.ts'

export type Brain = { think: (text: string, signal: AbortSignal) => AsyncIterable<string>; forget: () => void }

type Setup = { cwd: string; model: string; system: string; env: NodeJS.ProcessEnv; quietMs?: number }

const QUIET_MS = 60_000
const INTERRUPT_MS = 5_000
const ARGS = ['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--include-partial-messages', '--verbose']

function claude(o: Setup, on: { said: (text: string) => void; done: (trouble?: string) => void; gone: (why: string) => void }) {
  const p: ChildProcessWithoutNullStreams = spawn('claude', [...ARGS, '--model', o.model, '--system-prompt', o.system], { cwd: o.cwd, env: o.env })
  let why = 'Claude stopped. Say that again.', giveUp: ReturnType<typeof setTimeout> | undefined
  const over = () => { clearTimeout(giveUp); on.gone(why) }
  const watch = (ms = o.quietMs ?? QUIET_MS) => {
    clearTimeout(giveUp)
    giveUp = setTimeout(() => { why = 'Claude took too long. Say that again.'; p.kill('SIGKILL'); over() }, ms)
  }
  p.stderr.on('data', c => { console.error(`kage talk, claude: ${String(c).trim()}`) })
  p.stdin.on('error', over)
  p.on('error', e => { if ('code' in e && e.code === 'ENOENT') why = CLAUDE_MISSING; over() })
  p.on('close', over)
  createInterface({ input: p.stdout }).on('line', l => {
    watch()
    const e = parsed(l), said = field(field(field(e, 'event'), 'delta'), 'text')
    if (field(e, 'type') === 'stream_event' && typeof said === 'string') on.said(said)
    if (field(e, 'type') !== 'result') return
    clearTimeout(giveUp)
    on.done(field(e, 'is_error') ? `Claude could not answer: ${String(field(e, 'result') ?? field(e, 'subtype'))}` : undefined)
  })
  const send = (message: object) => { p.stdin.write(`${JSON.stringify(message)}\n`) }
  return { watch, send, stop: () => { clearTimeout(giveUp); p.kill() } }
}

export function openBrain(o: Setup): Brain {
  let live: ReturnType<typeof claude> | undefined
  let out: PassThrough | undefined
  let idle: Promise<void> = Promise.resolve()
  let settle = () => {}

  function wake() {
    const born: ReturnType<typeof claude> = claude(o, {
      said: text => { if (live === born && out?.writable) out.write(text) },
      done: trouble => {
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
    const to = live ??= wake()
    const mine = new PassThrough({ objectMode: true })
    out = mine
    idle = new Promise(r => { settle = r })
    to.watch()
    const cut = () => {
      if (mine.writableEnded) return
      mine.end()
      to.watch(Math.min(o.quietMs ?? QUIET_MS, INTERRUPT_MS))
      to.send({ type: 'control_request', request_id: crypto.randomUUID(), request: { subtype: 'interrupt' } })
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
  return { think, forget }
}
