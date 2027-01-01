#!/usr/bin/env node
import { openingOf } from '../core/coding-agents.ts'
import { typedInTerminal } from '../core/task.ts'
import { callingAgent } from './calling-agent.ts'
import { DB, needHub } from './home.ts'
import { askOrDie, ownerOnly } from './hub-ask.ts'
import { messageArgs, messageOf } from './message-args.ts'
import { repliesFrom } from './turn-replies.ts'

const USAGE = 'Usage: kage thread start [--wait] [--timeout 30m] <message, or - to read it from stdin>'
const { wait, span, timeoutMs, words } = messageArgs(process.argv.slice(2), USAGE)
ownerOnly('a session cannot start a chat for the owner.')
needHub(DB)
const text = messageOf(words)
if (!text) { console.error(USAGE); process.exit(2) }

const agent = callingAgent(), replies = repliesFrom()
const { key } = await askOrDie<{ ok?: true; key: string; refused?: string }>(agent ? { type: 'agent', action: 'start', agent, text } : { type: 'start', via: 'terminal', text }, 'Could not start a chat', r => r.ok, e => e.message)
if (wait) {
  console.error(`Started ${key}.`)
  await replies.print({ key, place: key, span, timeoutMs, opening: agent ? openingOf(agent, text) : typedInTerminal(text.split('\n')[0]!) })
} else console.log(key)
