import { RUNNER_FIXES, type RunnerCause } from './runner-health.ts'
import type { Task } from './task.ts'

export type Cut = 'failed' | 'stopped' | 'closed' | 'left' | 'blocked' | 'restarted' | 'unread' | 'limit'

export const RESUME_NOTE = 'You were cut off by a restart. Check what already ran before you go on. Do not repeat a send, a post or a deploy that already happened. The request is earlier in this session. If you cannot see it, say so in the thread and ask for it again.'

export const NOTHING_POSTED_NOTE = 'Nothing was posted in the thread for the request above, and your closing text is shown to no one. If it is an answer, post it with the reply tool, leaving out anything meant only for the owner. If silence was right, end again.'

const SAYS_NO_REPLY = /^(?:no (?:reply|response|answer)(?: is)? (?:needed|required|necessary)|nothing to (?:reply|add|answer|post))(?: here)?[.!]*$/i
export const silentOnPurpose = (closing: string) => SAYS_NO_REPLY.test(closing.trim())

const CHECK = 'Ask me to check what already ran.'
const WHAT_ENDED = {
  left: 'the session closed while work was still running',
  closed: 'the session closed while work was still running',
  restarted: 'Kage restarted while I was working on it',
  limit: 'the usage limit cut its second run, so I will not run it again',
}

export function cutLine(why: Cut, replied: boolean, cause?: RunnerCause, ran = false): string | undefined {
  if (why === 'stopped' || why === 'blocked') return undefined
  if (why === 'left' && replied) return 'Something I left running for this stopped when my session closed. Ask me if you still need it.'
  if (why === 'unread') return 'I did not finish this: Kage restarted before I read it. Send it again.'
  const lead = replied ? 'The reply above may be incomplete' : 'I did not finish this'
  const check = replied || ran
  if (why !== 'failed') return `${lead}: ${WHAT_ENDED[why]}. ${CHECK}`
  if (cause === 'signed-out') return `${lead}: Claude Code is signed out. Sign in to Claude on the computer Kage runs on (run claude, then /login), then ${check ? 'ask me to check what already ran' : 'send it again'}.`
  if (cause === 'token-refused') return `${lead}: Claude refused Kage's own Claude token. On the computer Kage runs on, run claude setup-token, then kage login, then ${check ? 'ask me to check what already ran' : 'send it again'}.`
  if (cause === 'account' || cause === 'model') return `${lead}. ${check ? `${RUNNER_FIXES[cause].replace(/, then send.*|\. The next.*/, '.')} ${CHECK}` : RUNNER_FIXES[cause]}`
  return `${lead}: the run ended with an error. ${check ? CHECK : 'Send it again. If it fails again, run kage doctor on the computer Kage runs on.'}`
}

export const quietSpan = (ms: number) => ms < 3600_000 ? `${Math.floor(ms / 60_000)} minutes` : `${Math.floor(ms / 3600_000)} hour${ms < 2 * 3600_000 ? '' : 's'}`

export const quietLine = (ms: number, mayStop: boolean) => `I have made no progress on this for ${quietSpan(ms)}, so I may be stuck. ${mayStop ? 'I have not ended it. To end it, tag me here with `stop now`, then send your request again.' : 'I have told the owner, who can stop it. I have not ended it.'}`

export type Unreplied = { tasks: Task[]; wrote: string }
