type Turn = { until: number; tasks: Set<string>; sending: number; someoneWaits: boolean }

export function chatTurns(o: { maxMs: number; now: () => number; answer: (chat: string) => void }) {
  const turns = new Map<string, Turn>()
  const running = (chat: string) => {
    const t = turns.get(chat)
    return t && t.until > o.now() ? t : undefined
  }
  const settle = (chat: string, t: Turn) => {
    if (t.tasks.size || t.sending || turns.get(chat) !== t) return
    turns.delete(chat)
    if (t.someoneWaits) o.answer(chat)
  }
  return {
    started(chat: string, task: string) {
      const t = running(chat) ?? { until: 0, tasks: new Set<string>(), sending: 0, someoneWaits: false }
      t.tasks.add(task)
      t.until = o.now() + o.maxMs
      turns.set(chat, t)
    },
    over(chat: string, task: string) {
      const t = turns.get(chat)
      if (t?.tasks.delete(task)) settle(chat, t)
    },
    sending(chat: string): (sent: boolean) => void {
      const t = running(chat)
      if (!t) return () => {}
      t.sending++
      return sent => {
        t.sending--
        if (sent) t.someoneWaits = false
        settle(chat, t)
      }
    },
    mustWait(chat: string): boolean {
      const t = running(chat)
      if (t) t.someoneWaits = true
      return !!t
    },
  }
}
