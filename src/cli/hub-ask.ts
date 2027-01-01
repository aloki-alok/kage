import type { AppCard } from '../core/app-contract.ts'
import { refusedLine } from '../core/board.ts'
import { callingAgent, whyAgent } from './calling-agent.ts'
import { askHub, inTerminal, NO_ANSWER, notRunning } from './home.ts'
import { errVoice } from './voice.ts'

export function die(line: string): never { console.error(line); process.exit(1) }
export const ownerOnly = (why: string) => { if (!inTerminal || process.env.KAGE_CLAUDE) die(`This shell runs inside Kage: ${why}`) }
export function ownerSaysYes(what: string) {
  if (callingAgent()) die(`An agent cannot ${what}: the owner runs this command in their own terminal. ${whyAgent()}`)
}

export const askRunning = <R>(question: object, unanswered: (e: Error) => R) => askHub<R>(question).catch((e: Error) => e.message === 'down' ? notRunning() : unanswered(e))

export async function askOrDie<R extends { refused?: string }>(question: object, failed: string, done: (r: R) => unknown, why = (_: Error) => 'Kage did not answer'): Promise<R> {
  const r = await askRunning<R>(question, e => ({ refused: why(e) }) as R)
  return done(r) ? r : die(`${failed}: ${r.refused ?? NO_ANSWER}.${'type' in question && question.type === 'agent' ? ` ${whyAgent()}` : ''}`)
}

export const olderHub = (command: string) => (e: Error) => e.message === 'silent' ? `Kage did not answer. If it still runs an older version, it learns ${command} at its next restart` : e.message

export async function askForText(question: object, command: string) {
  const silent = () => die(errVoice.says(`I'm not answering. If I run older code, kage restart picks up ${command}.`))
  const r = await askRunning<{ text?: string; refused?: string }>(question, silent)
  if (typeof r.refused === 'string') die(refusedLine(r.refused, inTerminal))
  return { text: r.text, older: `The hub runs older code: kage restart picks up ${command}.` }
}

export async function cardsFor(key: string) {
  const { rows } = await askOrDie<{ rows: AppCard[]; refused?: string }>({ type: 'cards' }, 'Could not check permissions', r => Array.isArray(r.rows))
  return rows.filter(card => card.key === key)
}
