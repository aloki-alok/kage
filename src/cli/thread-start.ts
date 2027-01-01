#!/usr/bin/env node
import { callingAgent, whyAgent } from './calling-agent.ts'
import { DB, needHub } from './home.ts'
import { askOrDie, olderHub, ownerOnly } from './hub-ask.ts'
import { messageArgs, messageOf } from './message-args.ts'
import { printJson } from './output.ts'
import { repliesFrom } from './turn-replies.ts'

const USAGE = 'Usage: kage thread start [--wait] [--timeout 30m] [--json] [--jq <filter>] <message, or - to read it from stdin>'
const { out, wait, span, timeoutMs, words } = messageArgs(process.argv.slice(2), USAGE, { wordsBefore: 0 })
ownerOnly('a session cannot start a chat for the owner.')
needHub(DB)
const text = messageOf(words)
if (!text) { console.error(USAGE); process.exit(2) }

const agent = callingAgent(), replies = wait ? repliesFrom() : undefined
const { key, held } = await askOrDie<{ ok?: true; held?: true; key: string; refused?: string }>(agent ? { type: 'agent', action: 'start', agent, text } : { type: 'start', via: 'terminal', text }, 'Could not start a chat', r => r.ok, olderHub('kage thread start'))
if (agent) console.error(whyAgent())
if (replies) {
  console.error(`Started ${key}.`)
  await replies.print({ out, key, place: key, span, timeoutMs, opening: text.split('\n')[0]! })
} else if (out.json) await printJson({ key, state: held ? 'held' : 'sent' }, out.jq)
else console.log(key)
