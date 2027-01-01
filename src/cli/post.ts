#!/usr/bin/env node
import { needHub } from './home.ts'
import { askOrDie, ownerOnly, ownerSaysYes } from './hub-ask.ts'
import { pickThread } from './pick-thread.ts'

const [place = '', ...words] = process.argv.slice(2)
const text = words.join(' ').trim()
if (!place || !text) { console.error('Usage: kage post <dm, or a thread: its place, key or Slack link in quotes> <text>'); process.exit(2) }
ownerOnly('a session posts with its own tools. The owner runs kage post in their own terminal.')
if (place !== 'dm') ownerSaysYes('post in a thread')
needHub()
const key = place === 'dm' ? undefined : (await pickThread(place, false)).key
const at = key && /^([A-Z0-9]+):(\d+\.\d+)$/.exec(key)
if (key && !at) { console.error(`kage post posts only in the DM with Kage or a Slack thread, and ${key} is neither.`); process.exit(1) }
await askOrDie<{ ok?: true; refused?: string }>({ type: 'say', text, ...at && { channel: at[1], thread_ts: at[2] } }, 'Not posted', r => r.ok)
console.log(`Posted ${key ? `in ${place}` : 'in the DM with Kage'}.`)
