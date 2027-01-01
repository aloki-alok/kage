import { OWNER_AGAIN, senderOf } from '../core/gate.ts'
import { markReached, readIn, type Reached } from '../core/rerun.ts'
import type { Task } from '../core/task.ts'
import type { ToSession } from './protocol.ts'
import type { Hub, Session } from './sdk-sessions.ts'

const ownerAgain = (t: Task): Task => ({ ...t, content: `${OWNER_AGAIN}\n${t.content}` })
const runsAgain = (s: Session, t: Task) => s.sender !== 'owner' && senderOf(t) === 'owner'

export function tellReached(o: Hub['o'], s: Session, turn: Session['turn'], how: Reached) {
  const marked = markReached(turn, how)
  if (marked.length) o.onReached?.(marked)
  o.hub().read(readIn(turn).filter(t => !runsAgain(s, t)))
}

export function sendAsOwners(o: Hub['o'], tasks: Task[], send: (m: ToSession) => void) {
  o.hub().read(tasks)
  for (const t of tasks) send(ownerAgain(t))
}
