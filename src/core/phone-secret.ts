import { createHash, timingSafeEqual } from 'node:crypto'

export const hashOf = (secret: string) => createHash('sha256').update(secret).digest('hex')

export const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export type Random = { below: (limit: number) => number; hex: (bytes: number) => string }
