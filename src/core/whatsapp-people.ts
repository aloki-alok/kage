import { oneLine } from './text.ts'

type WaContact = { id: string; name: string; pushname: string }
type WaGroup = { id: string; name: string }
export type WaChat = { chat: string; name: string }
type WaAddress = { kind: 'id'; id: string } | { kind: 'phone'; phone: string } | { kind: 'name'; name: string } | { kind: 'refused'; why: string }

export const isWaGroup = (chat: string) => chat.endsWith('@g.us')

export function waAddress(to: string): WaAddress {
  const said = oneLine(to)
  if (/^[\d-]+@(c\.us|g\.us|lid)$/.test(said)) return { kind: 'id', id: said }
  if (said.includes('@')) return { kind: 'refused', why: 'that is not a WhatsApp person or group' }
  if (/^\+?[\d\s().-]+$/.test(said)) {
    const phone = said.replace(/\D/g, '')
    return said.startsWith('+') && /^\d{8,15}$/.test(phone) ? { kind: 'phone', phone } : { kind: 'refused', why: 'a phone number needs its country code, such as +1 or +91' }
  }
  return words(said).length ? { kind: 'name', name: said } : { kind: 'refused', why: 'name the person, the group or the number' }
}

const words = (name: string) => name.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

const fits = (asked: string, name: string) => {
  const has = new Set(words(name))
  return words(asked).every(w => has.has(w))
}

export function namedChats(asked: string, contacts: WaContact[], groups: WaGroup[]): { saved: WaChat[]; unsure: WaChat[] } {
  const inAddressBook = (c: WaContact) => !!c.name && c.name !== c.pushname
  const saved = [...contacts.filter(inAddressBook), ...groups].filter(c => fits(asked, c.name))
  const unsure = contacts.filter(c => !inAddressBook(c) && fits(asked, c.pushname))
  return { saved: saved.map(c => ({ chat: c.id, name: c.name })), unsure: unsure.map(c => ({ chat: c.id, name: c.pushname })) }
}

const textIn = (row: unknown, key: string): string => {
  const value: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, key) : undefined
  return typeof value === 'string' ? value : ''
}
const rowsOf = (answer: unknown): unknown[] => Array.isArray(answer) ? answer : []

export const readContacts = (answer: unknown): WaContact[] => rowsOf(answer)
  .map(r => ({ id: textIn(r, 'id'), name: textIn(r, 'name'), pushname: textIn(r, 'pushname') }))
  .filter(c => /@(c\.us|lid)$/.test(c.id))

export const readGroups = (answer: unknown): WaGroup[] => rowsOf(answer)
  .map(r => ({ id: textIn(r, 'JID'), name: textIn(r, 'Name') }))
  .filter(g => isWaGroup(g.id))

const idIn = (row: unknown, key: string, kind: string) => {
  const id = textIn(row, key)
  return id.endsWith(kind) ? id : undefined
}
export const readLid = (answer: unknown) => ({ lid: idIn(answer, 'lid', '@lid'), phone: idIn(answer, 'pn', '@c.us') })
export const readCheckedPhone = (answer: unknown) =>
  typeof answer === 'object' && answer !== null && Reflect.get(answer, 'numberExists') === true ? idIn(answer, 'pn', '@c.us') ?? (textIn(answer, 'chatId') || undefined) : undefined

type Found = { kind: 'one'; chat: WaChat } | { kind: 'unsure'; near: WaChat[] } | { kind: 'none'; why: string }
export type WhatsAppDesk = {
  find: (to: string) => Promise<Found>
  send: (a: { chat: string; text: string; asked: string; carryOn?: string }) => Promise<{ kind: 'held' } | { kind: 'sent'; carriesOn: boolean }>
}
