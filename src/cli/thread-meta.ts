#!/usr/bin/env node
import { refusedLine } from '../core/board.ts'
import { askHub, DB, inTerminal, needHub, notRunning } from './home.ts'
import { outputFlags, printJson } from './output.ts'
import { pickThread } from './pick-thread.ts'
import { errVoice } from './voice.ts'

const [action, ...argv] = process.argv.slice(2)
const out = outputFlags(argv)
const [target = '', ...words] = out.args
const title = words.join(' ')
needHub(DB)
const { key, place } = await pickThread(target, false)
const r = await askHub<{ text?: string; refused?: string }>({ type: 'thread', key, action, ...title && { title } }).catch((e: Error) => {
  if (e.message === 'down') return notRunning()
  console.error(errVoice.says(`I'm not answering. If I run older code, kage restart picks up kage thread ${action}.`))
  return process.exit(1)
})
if (typeof r.refused === 'string') { console.error(refusedLine(r.refused, inTerminal)); process.exit(1) }
if (!r.text) { console.error(`The hub runs older code: kage restart picks up kage thread ${action}.`); process.exit(1) }
if (out.json) await printJson({ key, place, action, text: r.text }, out.jq)
else console.log(`${place}: ${r.text}`)
