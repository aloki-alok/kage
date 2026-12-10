import { test } from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { profileTools } from '../tools/profile-tools.ts'
import { emptyProfile, forget, record, type FactKey, type Profile, type Source } from '../../core/owner-profile.ts'
import type { ToolContext } from '../kage-tools.ts'

function setup(ownerActs: boolean, extra: Record<string, unknown> = {}) {
  let p: Profile = emptyProfile()
  const profile = { block: () => '', set: (k: FactKey, v: string, s: Source) => { p = record(p, k, v, s, 1) }, forget: (k: FactKey) => { p = forget(p, k) } }
  const c = { o: { profile, ...extra }, s: z.string(), ownerActs: () => ownerActs, name: undefined } as unknown as ToolContext
  return { tool: profileTools(c)[0]!, get: () => p }
}

test('the owner saves a fact as asked, and forgets it', async () => {
  const t = setup(true)
  assert.equal((await t.tool.run({ action: 'set', key: 'tone', value: 'short' })).isError, undefined)
  assert.equal(t.get().facts.tone?.source, 'asked')
  await t.tool.run({ action: 'forget', key: 'tone' })
  assert.equal(t.get().facts.tone, undefined)
})

test('a teammate task cannot change the profile', async () => {
  const t = setup(false)
  assert.equal((await t.tool.run({ action: 'set', key: 'phone', value: '+15550100' })).isError, true)
  assert.equal(t.get().facts.phone, undefined)
})

test('the dream saves only learned facts, even when it says asked', async () => {
  const t = setup(false, { dreamLessons: () => '' })
  await t.tool.run({ action: 'set', key: 'team', value: 'Ana', source: 'asked' })
  assert.equal(t.get().facts.team?.source, 'learned')
})

test('a kagelet gets no profile tool', () => {
  const c = { o: { profile: { block: () => '' } }, s: z.string(), ownerActs: () => true, name: 'k' } as unknown as ToolContext
  assert.deepEqual(profileTools(c), [])
})

test('the dream never writes the phone', async () => {
  const t = setup(false, { dreamLessons: () => '' })
  assert.equal((await t.tool.run({ action: 'set', key: 'phone', value: '+15550100' })).isError, true)
  assert.equal(t.get().facts.phone, undefined)
})
