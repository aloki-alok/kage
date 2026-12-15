import { test } from 'node:test'
import assert from 'node:assert/strict'
import { namedChats, readContacts, readGroups, waAddress } from '../whatsapp-people.ts'

const ASHA = { id: '15550000002@c.us', name: 'Asha Rao', pushname: 'asha ✨' }
const ASHOK = { id: '15550000003@c.us', name: 'Ashok Rao', pushname: 'ashok' }
const TRIP = { id: '120363000000000001@g.us', name: 'Goa trip' }

test('a number needs its country code, because the bridge reads a bare one as another country', () => {
  assert.deepEqual(waAddress('+1 (555) 000-0002'), { kind: 'phone', phone: '15550000002' })
  assert.equal(waAddress('5550000002').kind, 'refused')
  assert.equal(waAddress('+123').kind, 'refused')
})

test('a chat id goes through as it is, and a status broadcast or channel is refused', () => {
  for (const id of ['15550000002@c.us', '120363000000000001@g.us', '99000000000001@lid']) assert.deepEqual(waAddress(id), { kind: 'id', id })
  for (const id of ['status@broadcast', '1203@newsletter', 'asha@example.invalid']) assert.equal(waAddress(id).kind, 'refused')
})

test('a name keeps its words, and an empty one is refused', () => {
  assert.deepEqual(waAddress('  Asha   Rao '), { kind: 'name', name: 'Asha Rao' })
  assert.equal(waAddress('  ').kind, 'refused')
  assert.equal(waAddress('✨').kind, 'refused')
})

test('a name fits a saved contact by whole words, in any case', () => {
  assert.deepEqual(namedChats('asha', [ASHA, ASHOK], [TRIP]).saved, [{ chat: ASHA.id, name: 'Asha Rao' }])
  assert.deepEqual(namedChats('ash', [ASHA, ASHOK], []).saved, [])
})

test('every saved fit is returned, even when one is spelled exactly the same, so a first name never hides a second person', () => {
  const found = namedChats('Asha', [ASHA, { id: '15550000004@c.us', name: 'Asha', pushname: '' }], []).saved
  assert.deepEqual(found.map(f => f.name), ['Asha Rao', 'Asha'])
})

test('a group is found by its title', () => {
  assert.deepEqual(namedChats('goa trip', [ASHA], [TRIP]).saved, [{ chat: TRIP.id, name: 'Goa trip' }])
})

test('the name a stranger gave themselves is never a saved fit', () => {
  const stranger = { id: '15550000009@c.us', name: '', pushname: 'Mom' }, echoed = { id: '15550000008@c.us', name: 'Mom', pushname: 'Mom' }
  const found = namedChats('mom', [stranger, echoed], [])
  assert.deepEqual(found.saved, [])
  assert.deepEqual(found.unsure.map(f => f.chat), [stranger.id, echoed.id])
})

test('names in other scripts match too', () => {
  assert.equal(namedChats('आशा', [{ id: ASHA.id, name: 'आशा राव', pushname: '' }], []).saved.length, 1)
})

test('rows the bridge sends in another shape are dropped, not trusted', () => {
  assert.deepEqual(readContacts([null, 3, { id: 7 }, { id: ASHA.id, name: null }, { ...ASHA, extra: 1 }]), [{ id: ASHA.id, name: '', pushname: '' }, ASHA])
  assert.deepEqual(readContacts({ error: 'x' }), [])
  assert.deepEqual(readGroups([{ JID: TRIP.id, Name: 'Goa trip' }, { JID: ASHA.id, Name: 'not a group' }, {}]), [TRIP])
})
