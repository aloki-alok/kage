import { senderOf } from '../core/gate.ts'
import type { Task } from '../core/task.ts'
import type { Session } from './sdk-sessions.ts'

type InTurn = Session['turn'][number]
const notRead = (x: InTurn) => !x.read && !x.begun
const runsLaterAsOwners = (s: Session, x: InTurn) => (x.mid || x.late) && s.sender !== 'owner' && senderOf(x.task) === 'owner'

export const unreadIn = (s: Session | undefined): Task[] => !s ? [] : [...s.turn.filter(x => notRead(x) || runsLaterAsOwners(s, x)).map(x => x.task), ...s.held, ...s.again]

export function claudeWrote(s: Session) {
  for (const x of s.turn) if (!x.mid && !x.waits) x.begun = true
}

export function turnBegan(s: Session) {
  const first = s.turn[0]
  if (first && !first.mid && !first.waits) first.begun = true
}
