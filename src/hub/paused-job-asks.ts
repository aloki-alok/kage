import { withBrief } from '../core/ask-brief.ts'
import { threadOfJobLane } from '../core/conversations.ts'
import { openWaiting } from '../core/ledgers.ts'
import { oneLine } from '../core/text.ts'

type Ledger = { add: (name: 'waiting', cells: string[]) => void; text: (name: 'waiting') => string }
type Job = { id: string; key: string; prompt: string }

const NAME_MOST = 70

const about = (ledgers: Ledger, thread: string, id: string) => openWaiting(ledgers.text('waiting'))
  .filter(i => i.thread === thread && (i.what.startsWith(`Job ${id} is paused:`) || i.what.endsWith(`(job ${id})`)))

function nameOf(prompt: string): string {
  const name = oneLine(prompt).split(/ \(|[.?!](?: (?=[A-Z])|$)/)[0]!.trim()
  if (!name || /[`/]/.test(name)) return 'a scheduled check'
  return name.length > NAME_MOST ? `${name.slice(0, NAME_MOST).trimEnd()}…` : name
}

const OPTIONS_CELL = 10
const LINE_MOST = 240
const LET = 'Let '

export const editedScriptAsked = (ledgers: Ledger, job: Job) => about(ledgers, threadOfJobLane(job.key), job.id).some(i => i.what.startsWith(LET))

function askEditedScript(ledgers: Ledger, job: Job, thread: string, now: string) {
  const cells = ['open', thread, '', `${LET}“${nameOf(job.prompt)}” run its edited script? (job ${job.id})`]
  const options = [...cells, ...Array<string>(OPTIONS_CELL - cells.length).fill(''), JSON.stringify(['Let it run', 'Remove the check'])]
  ledgers.add('waiting', withBrief(options, {
    about: 'This is a check Kage runs for you on a schedule. Someone edited the script it uses.',
    now: oneLine(now).slice(0, LINE_MOST),
    pick: 'Let it run if you know about this edit. Until you answer, the check stays off and nothing else changes.',
  }))
}

export function askPausedJob(ledgers: Ledger, job: Job, why: string, edited?: string) {
  const thread = threadOfJobLane(job.key)
  if (edited) { closePausedJob(ledgers, job.key, job.id); askEditedScript(ledgers, job, thread, edited); return }
  const open = about(ledgers, thread, job.id)
  if (open.some(i => !i.what.startsWith(LET))) return
  if (open.length) closePausedJob(ledgers, job.key, job.id)
  const cells = ['open', thread, '', `Bring back “${nameOf(job.prompt)}”? (job ${job.id})`]
  ledgers.add('waiting', withBrief(cells, {
    about: 'This is a check Kage runs for you on a schedule.',
    now: why.includes('its probe is refused') ? 'Its script changed or is missing, so Kage stopped it to be safe.' : 'It needs a tool it may not use, so Kage stopped it.',
    pick: 'If you no longer need the check, leave it off. To bring it back, run the command Kage sent in your DM.',
  }))
}

export function closePausedJob(ledgers: Ledger, key: string, id: string) {
  const thread = threadOfJobLane(key)
  for (const i of about(ledgers, thread, id)) ledgers.add('waiting', ['expired', thread, '', i.what])
}
