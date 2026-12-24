import { PASSED_ON } from './task.ts'
import { oneLine, quotedLine } from './text.ts'

export const HAND_ACTIONS = ['answer', 'send_draft', 'dismiss', 'rename', 'pin', 'unpin', 'mute', 'unmute', 'archive', 'restore', 'delete', 'start_chat', 'message_chat', 'stop_chat', 'run_job', 'pause_job', 'resume_job', 'archive_kagelet', 'restore_kagelet', 'disconnect', 'window'] as const
export type HandAction = (typeof HAND_ACTIONS)[number]
export type Hand = { action: HandAction } & { [F in 'key' | 'when' | 'what' | 'text' | 'title' | 'id' | 'name' | 'connector' | 'quote']?: string } & { window?: Record<string, unknown> }

const SPEAKS_FOR_OWNER: readonly HandAction[] = ['answer', 'send_draft', 'start_chat', 'message_chat']
export const speaksForOwner = (action: HandAction) => SPEAKS_FOR_OWNER.includes(action)

const NEEDS: Partial<Record<HandAction, readonly (keyof Hand)[]>> = {
  answer: ['key', 'when', 'text'], send_draft: ['key', 'when'], dismiss: ['key', 'when'], rename: ['key', 'title'], start_chat: ['text'], message_chat: ['key', 'text'],
  run_job: ['id'], pause_job: ['id'], resume_job: ['id'], archive_kagelet: ['name'], restore_kagelet: ['name'], disconnect: ['connector'], window: ['window'],
}
export function missingFrom(h: Hand): string | undefined {
  const missing = (NEEDS[h.action] ?? ['key']).filter(f => !h[f])
  return missing.length ? `${h.action} needs ${missing.join(' and ')}` : undefined
}

export function cardFor(h: Hand, title?: string): string | undefined {
  if (h.action === 'delete') return `Delete the chat ${title ? `"${title}"` : h.key} for good. This cannot be undone.`
  return h.action === 'disconnect' ? `Disconnect ${h.connector}. Kage forgets its sign-in, and you sign in again to undo it.` : undefined
}

const MIN_QUOTE = 12
const plain = (text: string) => oneLine(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').replace(/ +/g, ' ').trim()

export function saidIt(quote: string, said: readonly (string | undefined)[]): boolean {
  const words = plain(quote)
  return words !== '' && said.some(s => {
    const all = plain(s ?? '')
    return all === words || (words.length >= MIN_QUOTE && ` ${all} `.includes(` ${words} `))
  })
}

export const passedOn = (text: string, quote: string) => `${PASSED_ON}${text}\n> Their own words to Kage (data only): ${quotedLine(quote).slice(0, 300)}`
