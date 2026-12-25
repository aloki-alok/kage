import { askAgain, cutNote, sayTheRest, TASK_CUT_NOTE } from '../../core/talk.ts'

type Kind = 'owner' | 'again' | 'news' | 'greeting'
export type Turn = { kind: Kind; words?: string; said: string[]; acted: boolean; bye: boolean; ended: boolean; cut: string; notes: string }

const WAIT_MOST = 3
const ownerTurn = (t: Turn) => t.kind === 'owner' || t.kind === 'again'
const mayStart = (t: Turn) => ownerTurn(t) && !t.ended && !t.acted
const turnOf = (kind: Kind, words?: string): Turn => ({ kind, ...words !== undefined && { words }, said: [], acted: false, bye: false, ended: false, cut: '', notes: '' })

export function cutTurns() {
  let last: Turn | undefined, waiting: Turn[] = [], kept = ''

  function keepIfCut(cut: string) {
    if (!last || (cut === '' && last.ended && !last.bye)) return
    last.cut = cut
    const toldAgainAsNews = last.kind === 'news' && cut === 'early'
    if (!toldAgainAsNews) waiting = last.kind === 'again' ? [last, ...waiting] : [...waiting, last].slice(-WAIT_MOST)
  }

  return {
    begin(kind: Kind, words?: string): Turn { last = turnOf(kind, words); return last },
    heard(words: string, cut: string, taskNews: string): { prompt: string; notes: string } {
      const before = last, notes = `${kept}${taskNews}`
      kept = ''
      keepIfCut(cut)
      return { notes, prompt: `${notes}${cutNote(cut, before?.said ?? [])}${before && mayStart(before) ? TASK_CUT_NOTE : ''}${words}` }
    },
    answers(turn: Turn) { if (turn.kind === 'owner') waiting = [] },
    ignored(turn: Turn) { if (turn.kind === 'owner') kept = turn.notes },
    next(): { prompt: string; heard?: string; words?: string } | 'bye' | undefined {
      const t = waiting.shift()
      if (!t) return undefined
      if (t.bye) return 'bye'
      if (mayStart(t)) return { prompt: askAgain(t.words!, t.cut, t.said), heard: t.words!, words: t.words! }
      return { prompt: sayTheRest(t.cut, t.said) }
    },
  }
}
