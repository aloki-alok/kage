import { createCipheriv, createECDH, createHash, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

type PushKeys = { publicKey: string; privateKey: string }
export type PushAddress = { endpoint: string; p256dh: string; auth: string }

const CURVE = 'prime256v1'
const RECORD_BYTES = 4096
const LAST_RECORD = Buffer.from([2])
const HEADER_BYTES = 16 + 4 + 1 + 65
const TAG_BYTES = 16
export const MAX_PUSH_TEXT_BYTES = RECORD_BYTES - HEADER_BYTES - LAST_RECORD.length - TAG_BYTES
const TOKEN_SECONDS = 12 * 3600
const KEPT_SECONDS = 24 * 3600
const CONTACT = 'https://github.com/aloki-alok/kage'

const bytes = (text: string) => Buffer.from(text, 'base64url')
const derive = (secret: Uint8Array, salt: Buffer, info: string | Buffer, length: number) => Buffer.from(hkdfSync('sha256', secret, salt, info, length))
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function newPushKeys(): PushKeys {
  const pair = createECDH(CURVE)
  const publicKey = pair.generateKeys('base64url')
  return { publicKey, privateKey: pair.getPrivateKey().toString('hex').padStart(64, '0') }
}

export function encrypted(text: string, phone: Pick<PushAddress, 'p256dh' | 'auth'>, once: { privateKey?: Buffer; salt: Buffer } = { salt: randomBytes(16) }): Buffer {
  const sender = createECDH(CURVE), theirs = bytes(phone.p256dh)
  if (once.privateKey) sender.setPrivateKey(once.privateKey)
  else sender.generateKeys()
  const ours = sender.getPublicKey()
  const shared = derive(sender.computeSecret(theirs), bytes(phone.auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32)
  const key = derive(shared, once.salt, 'Content-Encoding: aes128gcm\0', 16), nonce = derive(shared, once.salt, 'Content-Encoding: nonce\0', 12)
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  const size = Buffer.alloc(4)
  size.writeUInt32BE(RECORD_BYTES)
  return Buffer.concat([once.salt, size, Buffer.from([ours.length]), ours, cipher.update(text, 'utf8'), cipher.update(LAST_RECORD), cipher.final(), cipher.getAuthTag()])
}

export function signedBy({ publicKey, privateKey }: PushKeys, endpoint: string, now: number): string {
  const point = bytes(publicKey)
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: Buffer.from(privateKey, 'hex').toString('base64url'), x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + TOKEN_SECONDS, sub: CONTACT })}`
  return `vapid t=${body}.${sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${publicKey}`
}

export function pushRequest(keys: PushKeys, to: PushAddress, alert: { text: string; topic: string; loud: boolean }, now: number) {
  return {
    body: encrypted(alert.text, to),
    headers: {
      'authorization': signedBy(keys, to.endpoint, now),
      'content-type': 'application/octet-stream',
      'content-encoding': 'aes128gcm',
      'ttl': String(KEPT_SECONDS),
      'urgency': alert.loud ? 'high' : 'normal',
      'topic': createHash('sha256').update(`${keys.privateKey} ${alert.topic}`).digest('base64url').slice(0, 32),
    },
  }
}
