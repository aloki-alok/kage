const POLITE = '(?:[ ,]+(?:please|pls|kage))*[.!]*$'
const ACT = '(?:go ahead|do it|run it|go for it)'
const YES = new RegExp(`^(?:(?:yes|yep|yeah|ok|okay|sure)[ ,]+${ACT}|${ACT}|approve|approved)${POLITE}`, 'i')
const NO = new RegExp(`^(?:(?:no|nope)[ ,]+)?(?:(?:don'?t|do not) (?:run|do) it|deny)${POLITE}`, 'i')
const ALWAYS = /^always(?:,? (?:allow|allow it|fine|ok))?[.!]?$/i

type Card = { id: string; key: string }
type Answer = { id: string; behavior: 'allow' | 'deny'; always?: true }

export function threadCardAnswer(cards: Card[], chat: string, thread: string, text: string): Answer | undefined {
  const mine = cards.filter(c => c.key === `${chat}:${thread}`)
  const plain = text.trim().replace(/\s+/g, ' ')
  if (mine.length !== 1) return undefined
  const id = mine[0]!.id
  if (ALWAYS.test(plain)) return { id, behavior: 'allow', always: true }
  return YES.test(plain) ? { id, behavior: 'allow' } : NO.test(plain) ? { id, behavior: 'deny' } : undefined
}

export const threadVerdicts = (cards: () => Card[], verdict: (id: string, behavior: Answer['behavior'], always?: true) => boolean) =>
  (chat: string, thread: string, text: string): Answer['behavior'] | undefined => {
    const a = threadCardAnswer(cards(), chat, thread, text)
    return a && verdict(a.id, a.behavior, a.always) ? a.behavior : undefined
  }
