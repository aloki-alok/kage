#!/usr/bin/env node
import { DB, needHub, refusal } from './home.ts'
import { askRunning, die, ownerOnly, ownerSaysYes } from './hub-ask.ts'
import { pickChannel, pickThread } from './pick-thread.ts'
import { outputFlags, printJson } from './output.ts'

ownerOnly('a session cannot change the relay list.')
needHub(DB)
const out = outputFlags(process.argv.slice(2))
const [action = '', arg = '', channelArg = ''] = out.args
const wholeChannel = action !== 'list' && arg === 'channel'
if (!['allow', 'deny', 'list'].includes(action) || (action !== 'list' && !arg) || (wholeChannel && !channelArg)) {
  console.error('Usage: kage relay allow <place or key> | allow channel <#name or channel id> | deny <same> | list')
  process.exit(2)
}

if (action !== 'list') ownerSaysYes('open or close the relay for a thread')
const key = action === 'list' ? undefined : wholeChannel ? pickChannel(channelArg) : (await pickThread(arg, false)).key

const r = await askRunning<{ ok?: true; keys?: string[]; refused?: string }>({ type: 'relay', action, key }, () => die(`Kage did not answer.${action === 'list' ? '' : ' kage relay list shows whether it was saved.'}`))
if (!r.ok) die(refusal(r.refused))
if (action !== 'list') console.error(`${action === 'allow' ? 'Allowed' : 'Denied'} ${wholeChannel ? `every thread in ${key}` : key}.`)
if (out.json) printJson(r.keys, out.jq)
else console.log(r.keys!.length ? r.keys!.join('\n') : '(nothing is listed)')
