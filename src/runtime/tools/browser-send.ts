import type { Element, Snapshot } from '../../core/browser-act.ts'
import { askedWords, FIELDS, isSecret, onlyOpensABox, saidAsked, sendPrompt, type Draft } from '../../core/browser-send.ts'
import { claudeOnce, emptyRoom } from '../claude-once.ts'
import { log } from '../log.ts'
import type { ToolContext } from '../kage-tools.ts'

const MODEL = 'sonnet'
const TIMEOUT_MS = 20_000

export type SendJudge = (p: { system: string; prompt: string }) => Promise<string>
export type Sending = { url: string; control?: Element; key: string; drafts: Draft[]; snapshot: () => Promise<Snapshot> }

const shown = (e: Element) => ({ name: e.name, value: isSecret(e) ? '(hidden)' : e.value })
const filled = (page: Snapshot) => page.elements.filter(e => e.value && FIELDS.test(e.role))
const view = (page: Snapshot) => JSON.stringify([page.url, page.title, filled(page).map(shown)])

export function sendMemory(c: ToolContext) {
  const sent: unknown[] = []
  const went = (s: Sending) => void sent.push({ words: askedWords(c.ownerAsks()), url: s.url, control: s.control?.name, typed: s.drafts })
  async function asked(s: Sending): Promise<boolean> {
    const heard = () => JSON.stringify([c.ownerAsks().map(t => t.content), sent.length])
    const words = askedWords(c.ownerAsks()), before = heard()
    const judge = c.o.sendJudge ?? (p => claudeOnce({ ...p, model: MODEL, cwd: emptyRoom(c.o.dir), tools: '', timeoutMs: TIMEOUT_MS }))
    try {
      const page = await s.snapshot()
      if (page.url !== s.url) return false
      if (s.control && onlyOpensABox(s.control, s.drafts, filled(page))) return true
      if (!words) return false
      const fields = filled(page).slice(0, 20).map(shown).map(f => ({ name: f.name.slice(0, 200), value: f.value!.slice(0, 5000) }))
      const control = s.control && { role: s.control.role, ...shown(s.control) }
      const answer = await judge(sendPrompt({ words, page: { site: s.url, title: page.title, control, fields, typed: s.drafts, alreadySent: sent.slice(-20) } }))
      if (!saidAsked(answer) || view(await s.snapshot()) !== view(page) || heard() !== before) return false
    } catch (e) {
      log('the send judge failed, so the send waits for the owner', e instanceof Error ? e.message : typeof e)
      return false
    }
    went(s)
    return true
  }
  return { asked, went }
}
