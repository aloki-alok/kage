import { askAgain, asks, cutNote, sayTheRest, TASK_CUT_NOTE } from '../../core/talk.ts'

type Kind = 'owner' | 'again' | 'news' | 'greeting'
export type Turn = { kind: Kind; words?: string | undefined; asked: number; said: string[]; acted: boolean; bye: boolean; ended: boolean; failed: boolean; notes: string; openBefore: boolean; unanswered: boolean }

const KEEP_MS = 30_000
const stillOpen = (t: Turn) => t.unanswered || (t.failed && t.openBefore)
const leftAQuestion = (t: Turn | undefined) => !!t && (stillOpen(t) || t.said.some(asks))
const mayStart = (t: Turn): t is Turn & { words: string } => t.words !== undefined && !t.ended && !t.acted

export function cutTurns(now = Date.now) {
  let last: Turn | undefined, cutOff: { turn: Turn; cut: string } | undefined, kept = ''

  function wasCut(cut: string): typeof cutOff {
    if (!last || last.failed || (cut === '' && last.ended && !last.bye)) return undefined
    const newsToldAgain = last.kind === 'news' && cut === 'early'
    return newsToldAgain ? undefined : { turn: last, cut }
  }

  function begin(kind: Kind, words?: string, at = now()): Turn {
    const openBefore = leftAQuestion(last)
    last = { kind, words, asked: at, said: [], acted: false, bye: false, ended: false, failed: false, notes: '', openBefore, unanswered: kind !== 'owner' && openBefore }
    return last
  }

  return {
    begin,
    tellingNotAsking(cut: string): boolean {
      const said = last?.said ?? [], n = cut === '' ? NaN : Number(cut)
      return said[n] !== undefined && !stillOpen(last!) && !said.slice(0, n + 1).some(asks)
    },
    unanswered(words: string) { begin('owner', words).failed = true },
    heard(words: string, cut: string, taskNews: string): { prompt: string; notes: string } {
      const notes = `${kept}${taskNews}`, before = last
      kept = ''
      cutOff = wasCut(cut)
      return { notes, prompt: `${notes}${cutNote(cut, before?.said ?? [])}${before && !before.failed && mayStart(before) ? TASK_CUT_NOTE : ''}${words}` }
    },
    answers() { cutOff = undefined },
    ignored(turn: Turn) {
      if (turn.kind !== 'owner') return
      kept = turn.notes
      turn.unanswered = turn.openBefore
    },
    takeCutOff(): { prompt: string; words?: string; asked: number } | 'bye' | undefined {
      const was = cutOff
      cutOff = undefined
      if (!was || now() - was.turn.asked > KEEP_MS) return undefined
      const { turn, cut } = was
      if (turn.bye) return 'bye'
      return mayStart(turn) ? { prompt: askAgain(turn.words, cut, turn.said), words: turn.words, asked: turn.asked } : { prompt: sayTheRest(cut, turn.said), asked: turn.asked }
    },
  }
}
