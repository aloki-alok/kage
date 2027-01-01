import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPublicKey, verify } from 'node:crypto'
import { encrypted, newPushKeys, pushRequest, signedBy } from '../web-push.ts'

const RFC_8291 = {
  text: 'When I grow up, I want to be a watermelon',
  phone: { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
  sender: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

test('the encryption gives the exact bytes of the example in RFC 8291', () => {
  const body = encrypted(RFC_8291.text, RFC_8291.phone, { privateKey: Buffer.from(RFC_8291.sender, 'base64url'), salt: Buffer.from(RFC_8291.salt, 'base64url') })
  assert.equal(body.toString('base64url'), RFC_8291.body)
})

test('two alerts with the same words never look the same to the service that carries them', () => {
  assert.notDeepEqual(encrypted('same', RFC_8291.phone), encrypted('same', RFC_8291.phone))
})

test('the signature names only the service it is for, ends within a day, and checks with the public key the phone was given', () => {
  const keys = newPushKeys(), now = Date.UTC(2026, 11, 31)
  const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(signedBy(keys, 'https://push.example.com/send/abc?x=1', now))!
  const [head, claims, signature] = token!.split('.')
  const { aud, exp } = JSON.parse(Buffer.from(claims!, 'base64url').toString()) as { aud: string; exp: number }
  assert.equal(aud, 'https://push.example.com')
  assert.ok(exp * 1000 > now && exp * 1000 <= now + 24 * 3_600_000)
  assert.equal(key, keys.publicKey)
  const point = Buffer.from(keys.publicKey, 'base64url')
  const jwk = { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }
  assert.ok(verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature!, 'base64url')))
})

test('a request carries no readable words, and wakes a sleeping phone only for something loud', () => {
  const to = { endpoint: 'https://push.example.com/send/abc', ...RFC_8291.phone }, keys = newPushKeys()
  const loud = pushRequest(keys, to, { text: 'Kage needs your yes', topic: 'app:1', loud: true }, 0), quiet = pushRequest(keys, to, { text: 'Kage finished', topic: 'app:1', loud: false }, 0)
  assert.equal(loud.headers['urgency'], 'high')
  assert.equal(quiet.headers['urgency'], 'normal')
  assert.match(loud.headers['topic'], /^[\w-]{1,32}$/)
  assert.equal(loud.headers['topic'], quiet.headers['topic'])
  assert.doesNotMatch(JSON.stringify(loud.headers) + loud.body.toString('latin1'), /Kage needs|app:1/)
})

test('the service learns who sent an alert and not which chat it is about', () => {
  const [one, two] = [newPushKeys(), newPushKeys()], to = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', ...RFC_8291.phone }
  const ask = (keys: typeof one) => pushRequest(keys, to, { text: 'x', topic: 'mac:1', loud: true }, 0).headers
  assert.notEqual(ask(one)['topic'], ask(two)['topic'])
  const claims = JSON.parse(Buffer.from(ask(one)['authorization'].split('.')[1]!, 'base64url').toString())
  assert.match(claims.sub, /^https:/)
})
