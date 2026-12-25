import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export type TalkNote = (what: string, facts?: object) => void

const KEEP_MS = 30 * 86_400_000

function dropOld(dir: string) {
  for (const f of readdirSync(dir)) {
    if (f.endsWith('.jsonl') && Date.now() - statSync(join(dir, f)).mtimeMs > KEEP_MS) rmSync(join(dir, f))
  }
}

export function openTalkLog(dir: string, talk: string): TalkNote {
  const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${talk.slice(0, 8)}.jsonl`)
  let broken = false
  const tried = (step: () => void) => {
    if (broken) return
    try { step() } catch (e) { broken = true; console.error('kage talk: this talk is not logged:', e instanceof Error ? e.message : e) }
  }
  tried(() => { mkdirSync(dir, { recursive: true, mode: 0o700 }); dropOld(dir) })
  return (what, facts = {}) => tried(() => appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), what, ...facts })}\n`, { mode: 0o600 }))
}
