type Turn = { until: number; tasks: Set<string>; sending: number; someoneWaits: boolean; askedMeanwhile: boolean }

export function chatTurns(o: { maxMs: number; now: () => number; answer: (chat: string, askedMeanwhile: boolean) => void }) {
  const turns = new Map<string, Turn>()
  const running = (chat: string) => {
    const t = turns.get(chat)
    return t && t.until > o.now() ? t : undefined
  }
  const settle = (chat: string, t: Turn) => {
    if (t.tasks.size || t.sending || turns.get(chat) !== t) return
    turns.delete(chat)
    if (t.someoneWaits) o.answer(chat, t.askedMeanwhile)
  }
  const open = (chat: string) => {
    const t = running(chat) ?? { until: 0, tasks: new Set<string>(), sending: 0, someoneWaits: false, askedMeanwhile: false }
    t.until = o.now() + o.maxMs
    turns.set(chat, t)
    return t
  }
  return {
    started(chat: string, task: string) { open(chat).tasks.add(task) },
    over(chat: string, task: string) {
      const t = turns.get(chat)
      if (t?.tasks.delete(task)) settle(chat, t)
    },
    sending(chat: string): (sent: boolean) => void {
      const t = open(chat), { someoneWaits, askedMeanwhile } = t
      t.sending++
      t.someoneWaits = t.askedMeanwhile = false
      return sent => {
        t.sending--
        if (!sent) { t.someoneWaits ||= someoneWaits; t.askedMeanwhile ||= askedMeanwhile }
        settle(chat, t)
      }
    },
    mustWait(chat: string): boolean {
      const t = running(chat)
      if (t) { t.someoneWaits = true; t.askedMeanwhile ||= t.sending > 0 }
      return !!t
    },
  }
}
