import { z } from 'zod'
import { hashOf, sameHash } from './phone-secret.ts'

const IDLE_MOST_MS = 60 * 24 * 3_600_000
const NAME_MOST = 40
const HEX_16 = /^[0-9a-f]{16}$/
const HEX_64 = /^[0-9a-f]{64}$/

const time = z.number().int().nonnegative()
const device = z.strictObject({ id: z.string().regex(HEX_16), name: z.string().min(1).max(NAME_MOST + 8), tokenHash: z.string().regex(HEX_64), addedAt: time, seenAt: time, host: z.string().optional() })
const unrepeated = (devices: Device[]) => (['id', 'name', 'tokenHash'] as const).every(field => new Set(devices.map(d => d[field])).size === devices.length)
const stored = z.strictObject({ version: z.literal(1), devices: z.array(device).refine(unrepeated) })

export type Device = z.infer<typeof device>

export function phoneName(agent: string | undefined): string {
  if (/\biPhone\b/.test(agent ?? '')) return 'iPhone'
  if (/\biPad\b/.test(agent ?? '')) return 'iPad'
  return /\bAndroid\b/.test(agent ?? '') ? 'Android phone' : 'Phone'
}

function uniqueName(others: Device[], name: string): string {
  const taken = new Set(others.map(d => d.name.toLowerCase()))
  let candidate = name
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${name} ${n}`
  return candidate
}

const inUse = (devices: Device[], now: number) => devices.filter(d => now - d.seenAt < IDLE_MOST_MS)

function addDevice(devices: Device[], added: { id: string; token: string; name: string }, now: number): Device[] {
  const kept = inUse(devices, now)
  return [...kept, { id: added.id, name: uniqueName(kept, added.name), tokenHash: hashOf(added.token), addedAt: now, seenAt: now }]
}

const listDevices = (devices: Device[], now: number) =>
  inUse(devices, now).map(({ tokenHash: _, ...shown }) => shown)

function useDevice(devices: Device[], token: string | undefined, now: number): { devices: Device[]; device?: Device } {
  const kept = inUse(devices, now), hash = hashOf(token ?? '')
  const [found] = kept.filter(d => sameHash(d.tokenHash, hash))
  if (!token || !found) return { devices: kept }
  const seen = { ...found, seenAt: Math.max(found.seenAt, now) }
  return { devices: kept.map(d => d === found ? seen : d), device: seen }
}

const removeDevice = (devices: Device[], id: string) => devices.filter(d => d.id !== id)

function renameDevice(devices: Device[], id: string, name: string): Device[] | undefined {
  const clean = name.replace(/[\s\p{Cc}]+/gu, ' ').replace(/\p{C}/gu, '').replace(/ +/g, ' ').trim()
  if (!clean || clean.length > NAME_MOST || !devices.some(d => d.id === id)) return undefined
  const unique = uniqueName(devices.filter(d => d.id !== id), clean)
  return devices.map(d => d.id === id ? { ...d, name: unique } : d)
}

const storedDevices = (devices: Device[]) => ({ version: 1, devices })

function parseDevices(file: unknown): { devices: Device[] } | { refused: string } {
  const read = stored.safeParse(file)
  return read.success ? { devices: read.data.devices } : { refused: 'The list of phones is damaged, so no phone is let in. Remove the file and pair your phones again.' }
}

export const phoneDevices = { add: addDevice, list: listDevices, use: useDevice, rename: renameDevice, remove: removeDevice, stored: storedDevices, parse: parseDevices }
