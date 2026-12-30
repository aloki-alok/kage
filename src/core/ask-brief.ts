import { oneLine } from './text.ts'

const LINES = ['about', 'now', 'pick'] as const
export type AskBrief = Record<(typeof LINES)[number], string>

const MOST = 240
const BRIEF_CELL = 14
const CODE = /#\d{2,}|\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b|(?:^|\s)[~.]?\/\S+\/\S+|`/i
const HOW = 'The owner may have just woken up and reads only this card. Set brief to three plain lines: about, now and pick. about says what the thing is and who it affects, from zero. now says what happened. pick says what you would do, why, and what happens if they wait.'

const lineOf = (value: unknown, name: string) => {
  const line = value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[name] : undefined
  return typeof line === 'string' ? oneLine(line) : ''
}

const fits = (line: string) => line.length > 0 && line.length <= MOST

export function readBrief(value: unknown): AskBrief | undefined {
  const brief = { about: lineOf(value, 'about'), now: lineOf(value, 'now'), pick: lineOf(value, 'pick') }
  return LINES.every(name => fits(brief[name])) ? brief : undefined
}

export function briefRefusal(value: unknown): string | undefined {
  if (value === undefined) return `not sent: this question has no brief. ${HOW}`
  const wrong = LINES.find(name => !fits(lineOf(value, name)))
  if (wrong) return `not sent: write ${wrong} in 1 to ${MOST} characters. ${HOW}`
  return CODE.test(lineOf(value, 'about')) ? 'not sent: about holds a number, path or code the owner would have to look up. Say what the thing is in plain words, and keep the code for now or the message text' : undefined
}

export function briefOf(cell: string | undefined): AskBrief | undefined {
  if (!cell) return undefined
  try { return readBrief(JSON.parse(cell)) } catch { return undefined }
}

export function withBrief(cells: string[], brief: AskBrief | undefined): string[] {
  return brief ? [...cells, ...Array<string>(BRIEF_CELL - cells.length).fill(''), JSON.stringify(brief)] : cells
}
