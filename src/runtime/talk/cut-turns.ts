import { agrees, askAgain, asks, cutNote, refuses, sayTheRest, TASK_CUT_NOTE } from '../../core/talk.ts'

type Kind = 'owner' | 'again' | 'news' | 'greeting'
export type Turn = { kind: Kind; words?: string | undefined; request?: string | undefined; follows?: Turn | undefined; asked: number; said: string[]; acted: boolean; ignored: boolean; bye: boolean; ended: boolean; failed: boolean; notes: string; openBefore: boolean; unanswered: boolean }

const KEEP_MS = 30_000, ANSWER_MS = 120_000
const stillOpen = (t: Turn) => t.unanswered || (t.failed && t.openBefore)
const leftAQuestion = (t: Turn | undefined) => !!t && (stillOpen(t) || t.said.some(asks))
const passedOver = (t: Turn) => !t.said.length && !t.acted && (t.words === undefined || agrees(t.words) || (t.ignored && !refuses(t.words)))
const lastSaid = (t: Turn | undefined) => t && passedOver(t) ? t.follows : t
const mayStart = (t: Turn): t is Turn & { words: string } => t.words !== undefined && !t.ended && !t.acted

export function cutTurns(now = Date.now) {
  let last: Turn | undefined, cutOff: { turn: Turn; cut: string } | undefined, kept = ''

  function wasCut(cut: string): typeof cutOff {
    if (!last || last.failed || (cut === '' && last.ended && !last.bye)) return undefined
    const newsToldAgain = last.kind === 'news' && cut === 'early'
    return newsToldAgain ? undefined : { turn: last, cut }
  }

  function requestWith(words: string, follows: Turn | undefined): string {
    return follows?.request && !follows.acted && now() - follows.asked < ANSWER_MS && follows.said.some(asks) && agrees(words) ? `${follows.request}\n${words}` : words
  }

  function begin(kind: Kind, words?: string, at = now(), request?: string): Turn {
    const openBefore = leftAQuestion(last), follows = lastSaid(last)
    if (follows) follows.follows = undefined
    last = { kind, words, follows, asked: at, said: [], acted: false, ignored: false, bye: false, ended: false, failed: false, notes: '', openBefore, unanswered: kind !== 'owner' && openBefore }
    if (words !== undefined) last.request = request ?? requestWith(words, follows)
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
      turn.ignored = true
      if (turn.kind !== 'owner') return
      kept = turn.notes
      turn.unanswered = turn.openBefore
    },
    takeCutOff(): { prompt: string; words?: string; request?: string; asked: number } | 'bye' | undefined {
      const was = cutOff
      cutOff = undefined
      if (!was || now() - was.turn.asked > KEEP_MS) return undefined
      const { turn, cut } = was
      if (turn.bye) return 'bye'
      if (turn.request !== turn.words && refuses(last?.words ?? '')) return undefined
      return mayStart(turn) ? { prompt: askAgain(turn.words, cut, turn.said), words: turn.words, asked: turn.asked, ...turn.request !== undefined && { request: turn.request } } : { prompt: sayTheRest(cut, turn.said), asked: turn.asked }
    },
  }
}
