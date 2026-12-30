import type { Element, Snapshot } from '../../core/browser-act.ts'
import { askedWords, saidAsked, sendPrompt, type Draft } from '../../core/browser-send.ts'
import { claudeOnce, emptyRoom } from '../claude-once.ts'
import { log } from '../log.ts'
import type { ToolContext } from '../kage-tools.ts'

const MODEL = 'sonnet'
const TIMEOUT_MS = 20_000
const FIELDS = /^(textbox|combobox|searchbox|element)$/

export type SendJudge = (p: { system: string; prompt: string }) => Promise<string>
export type Sending = { url: string; control?: Element; key: string; drafts: Draft[]; snapshot: () => Promise<Snapshot> }

export function sendMemory(c: ToolContext) {
  const sent = new Map<string, unknown[]>()
  const task = () => c.ownerAsks()[0]?.origin.ts ?? ''
  const entry = (s: Sending) => ({ url: s.url, control: s.control?.name, typed: s.drafts })
  const went = (s: Sending) => void sent.set(task(), [...sent.get(task()) ?? [], entry(s)])
  async function asked(s: Sending): Promise<boolean> {
    const heard = () => JSON.stringify([c.ownerAsks().map(t => t.content), sent.get(task())?.length ?? 0])
    const words = askedWords(c.ownerAsks()), before = heard()
    if (!words) return false
    const judge = c.o.sendJudge ?? (p => claudeOnce({ ...p, model: MODEL, cwd: emptyRoom(c.o.dir), tools: '', timeoutMs: TIMEOUT_MS }))
    try {
      const page = await s.snapshot()
      if (page.url !== s.url) return false
      const fields = page.elements.filter(e => e.value && FIELDS.test(e.role)).slice(0, 20).map(e => ({ name: e.name.slice(0, 200), value: e.value!.slice(0, 5000) }))
      const answer = await judge(sendPrompt({ words, page: { site: s.url, title: page.title, control: s.control && { role: s.control.role, name: s.control.name, value: s.control.value }, fields, typed: s.drafts, alreadySent: sent.get(task()) ?? [] } }))
      if (!saidAsked(answer) || heard() !== before) return false
    } catch (e) {
      log('the send judge failed, so the send waits for the owner', e instanceof Error ? e.message : typeof e)
      return false
    }
    went(s)
    return true
  }
  return { asked, went }
}
