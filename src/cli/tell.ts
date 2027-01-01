#!/usr/bin/env node
import { openingOf } from '../core/coding-agents.ts'
import { typedInTerminal } from '../core/task.ts'
import { callingAgent } from './calling-agent.ts'
import { DB, needHub } from './home.ts'
import { askOrDie, olderHub, ownerOnly } from './hub-ask.ts'
import { messageArgs, messageOf } from './message-args.ts'
import { pickThread } from './pick-thread.ts'
import { printJson } from './output.ts'
import { repliesFrom } from './turn-replies.ts'

const USAGE = 'Usage: kage thread send [--wait] [--timeout 30m] [--json] [--jq <filter>] <place> <message, or - to read it from stdin>'
const { out, wait, span, timeoutMs, words: [arg = '', ...words] } = messageArgs(process.argv.slice(2), USAGE, { wordsBefore: 1 })
ownerOnly('a session cannot speak as the owner.')
needHub(DB)
const text = messageOf(words)
if (!arg || !text) { console.error(USAGE); process.exit(2) }

const { key, place } = await pickThread(arg)
const agent = callingAgent(), replies = wait ? repliesFrom() : undefined
await replies?.skipWritten(key)
const r = await askOrDie<{ ok?: true; held?: true; refused?: string }>(agent ? { type: 'agent', action: 'tell', agent, key, text } : { type: 'tell', key, text }, `Could not tell ${place}`, r => r.ok, agent ? olderHub('messages from a coding agent') : e => e.message)
console.error(r.held ? `Told ${place}. It is open in kage thread attach, so it reads this when you quit there.` : `Told ${place}.`)
if (replies) await replies.print({ out, key, place, span, timeoutMs, opening: agent ? openingOf(agent, text) : typedInTerminal(text.split('\n')[0]!) })
else if (out.json) await printJson({ key, state: r.held ? 'held' : 'sent' }, out.jq)
